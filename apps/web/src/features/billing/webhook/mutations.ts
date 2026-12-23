import "server-only";

import type { Stripe } from "@rallly/billing";
import { findSeatItem } from "@rallly/billing/lib/stripe";
import type { Prisma, SpaceTier } from "@rallly/database";
import { sendRawEmail } from "@rallly/emails";
import { sendLicenseKeyEmail } from "@rallly/emails/templates/license-key";
import * as Sentry from "@sentry/nextjs";
import { Clock, Data, Effect } from "effect";
import { getInstanceBranding } from "@/emails/branding";
import { env } from "@/env";
import { subscriptionFeedbackEmailDelayMs } from "@/features/billing/constants";
import { getSubscriptionFeedbackRecipient } from "@/features/billing/data";
import {
  cancellationReasonSchema,
  customerMetadataSchema,
  subscriptionMetadataSchema,
} from "@/features/billing/schema";
import { StripeClient } from "@/features/billing/service";
import {
  getSpaceTierGroupProperties,
  getSubscriptionDetails,
  hasUnreadableApiPollAddon,
  isActivationEvent,
  isSubscriptionActive,
  toDate,
  toSubscriptionRow,
} from "@/features/billing/webhook/utils";
import { queueEmails } from "@/features/email-queue/mutations";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import { licenseCheckoutMetadataSchema } from "@/features/licensing/schema";
import { licenseManager } from "@/features/licensing/service";
import { spaceExists } from "@/features/space/data";
import { fromPrisma, query, transaction, txQuery } from "@/lib/effect/db";
import { identifyGroup, posthog } from "@/lib/posthog";

function reportUnreadableApiPollAddon(subscription: Stripe.Subscription) {
  if (hasUnreadableApiPollAddon(subscription)) {
    Sentry.captureMessage("Unreadable API add-on price metadata", {
      level: "error",
      fingerprint: ["unreadable-api-addon"],
      extra: { subscriptionId: subscription.id },
    });
  }
}

/**
 * An event this handler cannot process: its payload or the state it points
 * at is not what the handler needs. The route answers with a non-2xx so
 * Stripe retries it, and reports it to Sentry.
 */
export class StripeWebhookEventError extends Data.TaggedError(
  "StripeWebhookEventError",
)<{ message: string }> {}

/** The licensing API or the mailer rejected; `cause` is their error. */
class LicenseDeliveryError extends Data.TaggedError("LicenseDeliveryError")<{
  cause: unknown;
}> {}

function licenseDelivery<A>(request: () => Promise<A>) {
  return Effect.tryPromise({
    try: request,
    catch: (cause) => new LicenseDeliveryError({ cause }),
  });
}

/**
 * The subscription as Stripe has it now, and when the fetch started. The
 * start, not the end: the answer is at least as new as that.
 */
const getExpandedSubscription = Effect.fnUntraced(function* (
  subscriptionId: string,
) {
  const stripe = yield* StripeClient;
  const syncedAt = new Date(yield* Clock.currentTimeMillis);
  const subscription = yield* stripe.request((client) =>
    client.subscriptions.retrieve(subscriptionId, {
      expand: ["items.data.price.currency_options"],
    }),
  );
  return { subscription, syncedAt };
});

/**
 * The user and space a subscription event is for, or null when the space
 * was cascade-deleted with its owner: there is nothing to sync, and failing
 * would make Stripe retry the event.
 */
const getSubscriptionOwner = Effect.fnUntraced(function* (
  subscription: Stripe.Subscription,
) {
  const res = subscriptionMetadataSchema.safeParse(subscription.metadata);

  if (!res.success) {
    return yield* new StripeWebhookEventError({
      message: "Invalid subscription metadata",
    });
  }

  const { userId, spaceId } = res.data;

  if (!(yield* fromPrisma(() => spaceExists(spaceId)))) {
    return null;
  }

  return { userId, spaceId };
});

/**
 * Makes subscription events for one space run one at a time. Must be the
 * first query of the transaction, so everything after it sees what the
 * previous event committed. Returns false when the space was deleted after
 * the caller's existence check (account deletion cancels the subscription in
 * Stripe and then cascades the space, racing this webhook).
 */
const lockSpace = Effect.fnUntraced(function* (spaceId: string) {
  // NO KEY, so rows that reference the space can still be inserted meanwhile
  const spaces = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM spaces WHERE id = ${spaceId} FOR NO KEY UPDATE
    `,
  );
  return spaces.length > 0;
});

/**
 * Whether the row already holds a later fetch than this one. The caller must
 * hold the space's lock, so the answer stays true until it has written.
 */
const isSupersededFetch = Effect.fnUntraced(function* (
  subscriptionId: string,
  syncedAt: Date,
) {
  const newer = yield* txQuery((tx) =>
    tx.subscription.count({
      where: { id: subscriptionId, syncedAt: { gt: syncedAt } },
    }),
  );
  return newer > 0;
});

/**
 * Recomputes a space's tier from its subscriptions so the tier reflects whether
 * *any* subscription is active, rather than the state of a single webhook event.
 * Must run after `lockSpace`, and after the triggering subscription's `active`
 * flag has been written in the same transaction.
 */
const syncSpaceTier = Effect.fnUntraced(function* (spaceId: string) {
  const activeSubscription = yield* txQuery((tx) =>
    tx.subscription.findFirst({
      where: { spaceId, active: true },
      select: { id: true },
    }),
  );

  const tier: SpaceTier = activeSubscription ? "pro" : "hobby";

  yield* txQuery((tx) =>
    tx.space.update({
      where: { id: spaceId },
      data: {
        tier,
        ...(tier === "hobby"
          ? { showBranding: false, hideAttribution: false }
          : {}),
      },
    }),
  );

  if (tier === "hobby") {
    yield* txQuery((tx) =>
      tx.spaceMemberInvite.deleteMany({ where: { spaceId } }),
    );
  }

  return tier;
});

const queueSubscriptionFeedbackEmail = Effect.fnUntraced(function* ({
  userId,
  subscriptionId,
  now,
}: {
  userId: string;
  subscriptionId: string;
  now: number;
}) {
  // Stripe can deliver the same event more than once
  const alreadyQueued = yield* txQuery((tx) =>
    tx.queuedEmail.count({
      where: { kind: "subscription_feedback", batchId: subscriptionId },
    }),
  );
  if (alreadyQueued === 0) {
    yield* queueEmails({
      kind: "subscription_feedback",
      userId,
      batchId: subscriptionId,
      subjectIds: [subscriptionId],
      sendAfter: new Date(now + subscriptionFeedbackEmailDelayMs),
    });
  }
});

function captureSubscriptionCreate({
  userId,
  spaceId,
  interval,
  tier,
}: {
  userId: string;
  spaceId: string;
  interval: string;
  tier: string;
}) {
  posthog()?.capture({
    distinctId: userId,
    event: "subscription_create",
    properties: {
      interval,
      $set: {
        tier,
      },
    },
    groups: {
      space: spaceId,
    },
  });
}

const upsertPaymentMethod = Effect.fnUntraced(function* (
  userId: string,
  paymentMethod: Stripe.PaymentMethod,
) {
  yield* query((db) =>
    db.paymentMethod.upsert({
      where: {
        id: paymentMethod.id,
      },
      create: {
        id: paymentMethod.id,
        userId,
        type: paymentMethod.type,
        data: paymentMethod[paymentMethod.type] as Prisma.JsonObject,
      },
      update: {
        type: paymentMethod.type,
        data: paymentMethod[paymentMethod.type] as Prisma.JsonObject,
      },
    }),
  );
});

const onCheckoutSessionCompleted = Effect.fnUntraced(function* (
  event: Stripe.Event,
) {
  const checkoutSession = event.data.object as Stripe.Checkout.Session;

  if (checkoutSession.subscription !== null) {
    return;
  }

  const { success, data } = licenseCheckoutMetadataSchema.safeParse(
    checkoutSession.metadata,
  );

  if (!success) {
    // If there is no metadata than this is likely a donation from a payment link
    console.info("No metadata found for session: ", checkoutSession.id);
    return;
  }

  const { licenseType, version, seats } = data;

  const customerDetails = checkoutSession.customer_details;

  if (!customerDetails) {
    return yield* new StripeWebhookEventError({
      message: `No customer details found for session: ${checkoutSession.id}`,
    });
  }

  const { email } = customerDetails;

  if (!email) {
    return yield* new StripeWebhookEventError({
      message: `No email found for customer details in session: ${checkoutSession.id}`,
    });
  }

  const license = yield* licenseDelivery(() =>
    licenseManager.createLicense({
      type: licenseType,
      licenseeEmail: email,
      licenseeName: customerDetails.name ?? undefined,
      version,
      seats,
      idempotencyKey: checkoutSession.id,
    }),
  );

  if (!license || !license.data) {
    return yield* new StripeWebhookEventError({
      message: `Failed to create license for session: ${checkoutSession.id} - ${license?.error}`,
    });
  }

  const licenseKey = license.data.key;
  const branding = yield* fromPrisma(() => getInstanceBranding());

  yield* licenseDelivery(() =>
    sendLicenseKeyEmail({
      to: email,
      from: { name: "Luke from Rallly", address: env.SUPPORT_EMAIL },
      branding,
      props: {
        licenseKey,
        seats,
        tier: licenseType,
      },
    }),
  );

  posthog()?.capture({
    distinctId: email,
    event: "license_purchase",
    properties: {
      licenseType,
      seats,
      version,
      stripeEventId: event.id,
      $set: {
        tier: licenseType,
      },
    },
  });
});

function onCheckoutSessionExpired(event: Stripe.Event) {
  return Effect.sync(() => {
    const session = event.data.object as Stripe.Checkout.Session;
    // When a Checkout Session expires, the customer's email isn't returned in
    // the webhook payload unless they give consent for promotional content
    const email = session.customer_details?.email;
    const recoveryUrl = session.after_expiration?.recovery?.url;
    const userId = session.metadata?.userId;

    if (!userId) {
      Sentry.captureMessage("No user ID found in Checkout Session metadata");
      return;
    }

    // Do nothing if the Checkout Session has no email or recovery URL
    if (!email || !recoveryUrl) {
      Sentry.captureMessage(
        "No email or recovery URL found in Checkout Session",
      );
      return;
    }

    // TODO (Luke Vella) [2025-08-04]: We may want to send the user an email to users who do not complete checkout
  });
}

const onCustomerCreated = Effect.fnUntraced(function* (event: Stripe.Event) {
  const customer = event.data.object as Stripe.Customer;

  const res = customerMetadataSchema.safeParse(customer.metadata);

  if (!res.success) {
    // If there's no userId in metadata, ignore the event
    return;
  }

  const { userId } = res.data;

  // Update the user with the customer id
  yield* query((db) =>
    db.user.update({
      where: {
        id: userId,
      },
      data: {
        customerId: customer.id,
      },
    }),
  );
});

const onCustomerDeleted = Effect.fnUntraced(function* (event: Stripe.Event) {
  const customer = event.data.object as Stripe.Customer;

  // Find and update the user with this customerId
  yield* query((db) =>
    db.user.updateMany({
      where: {
        customerId: customer.id,
      },
      data: {
        customerId: null,
      },
    }),
  );
});

const onCustomerSubscriptionCreated = Effect.fnUntraced(function* (
  event: Stripe.Event,
) {
  const { subscription, syncedAt } = yield* getExpandedSubscription(
    (event.data.object as Stripe.Subscription).id,
  );

  const isActive = isSubscriptionActive(subscription);
  const activated = isActivationEvent(event);
  const row = toSubscriptionRow(subscription);
  reportUnreadableApiPollAddon(subscription);

  const owner = yield* getSubscriptionOwner(subscription);

  if (!owner) {
    return;
  }

  const { userId, spaceId } = owner;
  const now = yield* Clock.currentTimeMillis;

  const synced = yield* transaction(
    Effect.gen(function* () {
      if (!(yield* lockSpace(spaceId))) {
        return null;
      }

      const superseded = yield* isSupersededFetch(subscription.id, syncedAt);
      if (!superseded) {
        yield* txQuery((tx) =>
          tx.subscription.upsert({
            where: { id: subscription.id },
            create: {
              id: subscription.id,
              userId,
              active: isActive,
              ...row,
              status: subscription.status,
              createdAt: toDate(subscription.created),
              periodStart: toDate(subscription.current_period_start),
              periodEnd: toDate(subscription.current_period_end),
              cancelAtPeriodEnd: subscription.cancel_at_period_end,
              syncedAt,
              spaceId,
            },
            update: {
              id: subscription.id,
              userId,
              active: isActive,
              ...row,
              status: subscription.status,
              createdAt: toDate(subscription.created),
              periodStart: toDate(subscription.current_period_start),
              periodEnd: toDate(subscription.current_period_end),
              cancelAtPeriodEnd: subscription.cancel_at_period_end,
              syncedAt,
              spaceId,
            },
          }),
        );
      }

      if (activated) {
        yield* queueSubscriptionFeedbackEmail({
          userId,
          subscriptionId: subscription.id,
          now,
        });
      }

      return { tier: yield* syncSpaceTier(spaceId), superseded };
    }),
  );

  if (synced === null) {
    return;
  }

  const { tier, superseded } = synced;

  // The event that wrote the newer data reports the seat count
  if (!superseded) {
    identifyGroup({
      groupType: "space",
      groupKey: spaceId,
      properties: {
        seat_count: row.quantity,
        ...getSpaceTierGroupProperties(tier),
      },
    });
  }

  if (activated) {
    captureSubscriptionCreate({
      userId,
      spaceId,
      interval: row.interval,
      tier,
    });
  }
});

const onCustomerSubscriptionDeleted = Effect.fnUntraced(function* (
  event: Stripe.Event,
) {
  const stripe = yield* StripeClient;
  const { subscription, syncedAt } = yield* getExpandedSubscription(
    (event.data.object as Stripe.Subscription).id,
  );

  // void any unpaid invoices
  const invoices = yield* stripe.request((client) =>
    client.invoices.list({
      subscription: subscription.id,
      status: "open",
    }),
  );

  for (const invoice of invoices.data) {
    yield* stripe.request((client) => client.invoices.voidInvoice(invoice.id));
  }

  const owner = yield* getSubscriptionOwner(subscription);

  if (!owner) {
    return;
  }

  const { userId, spaceId } = owner;

  const tier = yield* transaction(
    Effect.gen(function* () {
      if (!(yield* lockSpace(spaceId))) {
        return null;
      }

      // Written whatever the row holds: a cancelled subscription never comes
      // back. updateMany so a missing row doesn't abort the transaction before
      // the tier sync runs.
      yield* txQuery((tx) =>
        tx.subscription.updateMany({
          where: {
            id: subscription.id,
          },
          data: {
            active: false,
            status: "canceled",
            syncedAt,
          },
        }),
      );

      return yield* syncSpaceTier(spaceId);
    }),
  );

  if (tier === null) {
    return;
  }

  identifyGroup({
    groupType: "space",
    groupKey: spaceId,
    properties: getSpaceTierGroupProperties(tier),
  });

  // Analytics only: malformed price data must not make Stripe retry an event
  // whose cleanup has already run.
  let details: {
    interval: string | null;
    amount: number | null;
    currency: string | null;
  };
  try {
    details = getSubscriptionDetails(subscription);
  } catch {
    details = { interval: null, amount: null, currency: null };
  }
  const cancelReason = cancellationReasonSchema.safeParse(
    subscription.metadata.cancelReason,
  );
  const endedAt = subscription.ended_at ?? event.created;

  posthog()?.capture({
    distinctId: userId,
    event: "subscription_cancel",
    properties: {
      // null when cancelled outside the app: dunning, the account deletion
      // reaper, or the Stripe dashboard.
      reason: cancelReason.success ? cancelReason.data : null,
      comment: subscription.cancellation_details?.comment ?? null,
      stripe_feedback: subscription.cancellation_details?.feedback ?? null,
      // cancellation_requested, payment_failed or payment_disputed
      stripe_reason: subscription.cancellation_details?.reason ?? null,
      tenure_days: Math.floor((endedAt - subscription.start_date) / 86400),
      interval: details.interval,
      amount: details.amount,
      currency: details.currency,
      seats: findSeatItem(subscription)?.quantity ?? null,
      $set: {
        tier,
      },
    },
    groups: {
      space: spaceId,
    },
  });
});

const onCustomerSubscriptionUpdated = Effect.fnUntraced(function* (
  event: Stripe.Event,
) {
  if (event.type !== "customer.subscription.updated") {
    return;
  }

  const { subscription, syncedAt } = yield* getExpandedSubscription(
    (event.data.object as Stripe.Subscription).id,
  );

  const isActive = isSubscriptionActive(subscription);
  const activated = isActivationEvent(event);
  const row = toSubscriptionRow(subscription);
  reportUnreadableApiPollAddon(subscription);

  const owner = yield* getSubscriptionOwner(subscription);

  if (!owner) {
    return;
  }

  const { userId, spaceId } = owner;
  const now = yield* Clock.currentTimeMillis;

  // Update the subscription in the database
  const synced = yield* transaction(
    Effect.gen(function* () {
      if (!(yield* lockSpace(spaceId))) {
        return null;
      }

      const superseded = yield* isSupersededFetch(subscription.id, syncedAt);
      if (!superseded) {
        yield* txQuery((tx) =>
          tx.subscription.upsert({
            where: {
              id: subscription.id,
            },
            update: {
              active: isActive,
              ...row,
              status: subscription.status,
              periodStart: toDate(subscription.current_period_start),
              periodEnd: toDate(subscription.current_period_end),
              cancelAtPeriodEnd: subscription.cancel_at_period_end,
              syncedAt,
            },
            create: {
              id: subscription.id,
              userId,
              spaceId,
              active: isActive,
              ...row,
              status: subscription.status,
              createdAt: toDate(subscription.created),
              periodStart: toDate(subscription.current_period_start),
              periodEnd: toDate(subscription.current_period_end),
              cancelAtPeriodEnd: subscription.cancel_at_period_end,
              syncedAt,
            },
          }),
        );
      }

      if (activated) {
        yield* queueSubscriptionFeedbackEmail({
          userId,
          subscriptionId: subscription.id,
          now,
        });
      }

      return { tier: yield* syncSpaceTier(spaceId), superseded };
    }),
  );

  if (synced === null) {
    return;
  }

  const { tier, superseded } = synced;

  // The event that wrote the newer data reports the seat count
  if (!superseded) {
    identifyGroup({
      groupType: "space",
      groupKey: spaceId,
      properties: {
        seat_count: row.quantity,
        ...getSpaceTierGroupProperties(tier),
      },
    });
  }

  posthog()?.capture({
    distinctId: userId,
    event: "subscription_update",
    properties: {
      interval: row.interval,
      quantity: row.quantity,
      $set: {
        tier,
      },
    },
    groups: {
      space: spaceId,
    },
  });

  if (activated) {
    captureSubscriptionCreate({
      userId,
      spaceId,
      interval: row.interval,
      tier,
    });
  }
});

/**
 * Upserts a payment method for the user who owns its customer. `upsert` so
 * an update succeeds even if the attach event was missed.
 */
const syncPaymentMethod = Effect.fnUntraced(function* (event: Stripe.Event) {
  const paymentMethod = event.data.object as Stripe.PaymentMethod;

  // Only handle payment methods that are attached to a customer
  if (!paymentMethod.customer) {
    return;
  }

  // Find the user associated with this customer
  const user = yield* query((db) =>
    db.user.findFirst({
      where: {
        customerId: paymentMethod.customer as string,
      },
    }),
  );

  if (!user) {
    return yield* new StripeWebhookEventError({
      message: `No user found for customer ${paymentMethod.customer}`,
    });
  }

  yield* upsertPaymentMethod(user.id, paymentMethod);
});

const onPaymentMethodDetached = Effect.fnUntraced(function* (
  event: Stripe.Event,
) {
  const paymentMethod = event.data.object as Stripe.PaymentMethod;

  // deleteMany so repeated detach events don't throw when the record is gone
  yield* query((db) =>
    db.paymentMethod.deleteMany({
      where: {
        id: paymentMethod.id,
      },
    }),
  );
});

/**
 * Syncs one Stripe event into the database. `handled` is false for an event
 * type this app does not subscribe to. A failure Stripe should retry is
 * `StripeWebhookEventError` or a database error; a Stripe, licensing or mail
 * failure is a defect carrying the original error.
 */
export const handleStripeWebhookEvent = Effect.fn(
  "billing.handleStripeWebhookEvent",
)(
  function* (event: Stripe.Event) {
    switch (event.type) {
      case "checkout.session.completed":
        yield* onCheckoutSessionCompleted(event);
        break;
      case "checkout.session.expired":
        yield* onCheckoutSessionExpired(event);
        break;
      case "customer.created":
        yield* onCustomerCreated(event);
        break;
      case "customer.deleted":
        yield* onCustomerDeleted(event);
        break;
      case "customer.subscription.created":
        yield* onCustomerSubscriptionCreated(event);
        break;
      case "customer.subscription.deleted":
        yield* onCustomerSubscriptionDeleted(event);
        break;
      case "customer.subscription.updated":
        yield* onCustomerSubscriptionUpdated(event);
        break;
      case "payment_method.attached":
        yield* syncPaymentMethod(event);
        break;
      case "payment_method.detached":
        yield* onPaymentMethodDetached(event);
        break;
      case "payment_method.automatically_updated":
      case "payment_method.updated":
        yield* syncPaymentMethod(event);
        break;
      default:
        return { handled: false };
    }

    return { handled: true };
  },
  Effect.catchTags({
    StripeRequestError: (error) => Effect.die(error.cause),
    LicenseDeliveryError: (error) => Effect.die(error.cause),
  }),
);

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

/**
 * Sends the founder's feedback request queued when a subscription starts.
 * The subject is the subscription, so one cancelled before the send gets no
 * email.
 */
export const sendSubscriptionFeedbackEmail = Effect.fn(
  "billing.sendSubscriptionFeedbackEmail",
)(function* ({ subjectId }: { id: string; subjectId: string }) {
  const subscription = yield* Effect.tryPromise({
    try: () => getSubscriptionFeedbackRecipient(subjectId),
    catch: failWith("Failed to load the subscription"),
  });
  if (!subscription?.active) {
    return yield* new QueuedEmailSkipped({
      reason: "Subscription no longer active",
    });
  }
  const { user } = subscription;
  if (user.deletedAt) {
    return yield* new QueuedEmailSkipped({ reason: "User no longer exists" });
  }
  if (user.banned) {
    return yield* new QueuedEmailSkipped({ reason: "User is banned" });
  }

  // The mailer logs and swallows transport failures, so its result is what
  // tells a sent email from a failed one.
  const sent = yield* Effect.tryPromise({
    try: () =>
      sendRawEmail({
        to: user.email,
        from: { name: "Luke from Rallly", address: env.SUPPORT_EMAIL },
        subject: "Thanks for subscribing to Rallly Pro",
        text: [
          "Hey there,",
          "Thanks so much for subscribing to Rallly Pro! I really appreciate your support.",
          "I'd love to learn more about how you're using Rallly. What kind of events are you scheduling? Are there any features you wish Rallly had?",
          "Just hit reply and let me know. I read every response and it helps shape what we build next.",
          "Luke\nFounder, Rallly",
        ].join("\n\n"),
      }),
    catch: failWith("Failed to send the subscription feedback email"),
  });
  if (!sent) {
    return yield* new QueuedEmailFailed({ message: "Transport failed" });
  }
});
