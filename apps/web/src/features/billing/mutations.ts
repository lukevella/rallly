import "server-only";

import type { Stripe } from "@rallly/billing";
import {
  ACCOUNT_PORTAL_CONFIG_VERSION,
  PORTAL_CONFIG_PURPOSE,
  portalConfigPriceKey,
} from "@rallly/billing/lib/portal";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { Deferred, Effect, Exit } from "effect";
import { isBillingEnabled } from "@/features/billing/constants";
import type {
  BillingReturnFlow,
  CancellationReason,
} from "@/features/billing/schema";
import type { StripeRequestError } from "@/features/billing/service";
import { StripeClient } from "@/features/billing/service";
import {
  groupPortalPricesByProduct,
  isStripeResourceMissingError,
} from "@/features/billing/utils";
import { Database, fromPrisma } from "@/lib/effect/db";

// Every exported mutation ends with a `StripeRequestError` catch that turns
// any Stripe failure it does not branch on into a defect carrying the Stripe
// error itself, so `runEffect` rethrows it exactly as the Promise version
// threw it and no caller has to fold an error it can only rethrow.

const findConfigurationByMetadata = Effect.fnUntraced(function* (
  match: Record<string, string>,
) {
  const stripe = yield* StripeClient;
  // Auto-paginate so a match isn't missed when many stale configs still exist
  // (pre-cleanup). The live configs are the newest, so this returns on the
  // first page in practice.
  return yield* stripe.request(async (client) => {
    const configs = client.billingPortal.configurations.list({
      active: true,
      limit: 100,
    });
    for await (const config of configs) {
      const metadata = config.metadata ?? {};
      if (
        Object.entries(match).every(([key, value]) => metadata[key] === value)
      ) {
        return config.id;
      }
    }
    return undefined;
  });
});

const createFlowsConfiguration = Effect.fnUntraced(function* ({
  priceIds,
  currentPriceId,
}: {
  priceIds: string[];
  currentPriceId: string;
}) {
  const stripe = yield* StripeClient;
  const priceKey = portalConfigPriceKey(priceIds);

  const prices = yield* Effect.forEach(
    [...new Set(priceIds)],
    (priceId) =>
      stripe
        .request((client) => client.prices.retrieve(priceId))
        .pipe(
          Effect.map((price) => ({
            id: price.id,
            product: price.product as string,
            interval: price.recurring?.interval ?? null,
          })),
        ),
    { concurrency: "unbounded" },
  );
  const pricesByProduct = groupPortalPricesByProduct({
    prices,
    currentPriceId,
  });

  return yield* stripe.request((client) =>
    client.billingPortal.configurations.create(
      {
        business_profile: {
          headline: "Update your subscription",
        },
        features: {
          subscription_update: {
            enabled: true,
            default_allowed_updates: ["price", "quantity"],
            // Invoice prorations immediately so seat additions are charged
            // right away rather than deferred onto the next renewal invoice.
            proration_behavior: "always_invoice",
            products: [...pricesByProduct.entries()].map(
              ([product, prices]) => ({
                product,
                prices,
              }),
            ),
          },
          // Cancellation is in-app so the retention moment is ours.
          subscription_cancel: { enabled: false },
          payment_method_update: { enabled: true },
          invoice_history: { enabled: true },
        },
        metadata: {
          purpose: PORTAL_CONFIG_PURPOSE.flows,
          prices: priceKey,
        },
      },
      {
        // Collapse concurrent first-time creation across processes into a
        // single config; the cleanup script would otherwise leave duplicates
        // active forever.
        idempotencyKey: `portal-config-flows-${priceKey}`,
      },
    ),
  );
});

const createAccountConfiguration = Effect.fnUntraced(function* () {
  const stripe = yield* StripeClient;
  return yield* stripe.request((client) =>
    client.billingPortal.configurations.create(
      {
        business_profile: {
          headline: "Manage your billing details",
        },
        features: {
          customer_update: {
            enabled: true,
            allowed_updates: ["name", "address", "tax_id"],
          },
          payment_method_update: { enabled: true },
          invoice_history: { enabled: true },
          // Stripe's create type requires these even when disabled.
          subscription_update: {
            enabled: false,
            default_allowed_updates: null,
            products: null,
          },
          subscription_cancel: { enabled: false },
        },
        metadata: {
          purpose: PORTAL_CONFIG_PURPOSE.account,
          version: ACCOUNT_PORTAL_CONFIG_VERSION,
        },
      },
      {
        idempotencyKey: `portal-config-account-v${ACCOUNT_PORTAL_CONFIG_VERSION}`,
      },
    ),
  );
});

// Memoised per server process and per identity. Concurrent callers share
// the one lookup (and create) in flight; a resolved id stays for warm
// invocations; a failure clears the entry so the next call retries.
const configurationIds = new Map<
  string,
  Deferred.Deferred<string, StripeRequestError>
>();

function memoiseConfigurationId<R>(
  key: string,
  resolve: Effect.Effect<string, StripeRequestError, R>,
) {
  return Effect.suspend(() => {
    const pending = configurationIds.get(key);
    if (pending) {
      return Deferred.await(pending);
    }
    const deferred = Deferred.makeUnsafe<string, StripeRequestError>();
    // Publish the entry and install its cleanup with no interrupt between
    // them, so an interrupted lookup cannot leave a Deferred pending forever.
    return Effect.uninterruptibleMask((restore) => {
      configurationIds.set(key, deferred);
      return restore(resolve).pipe(
        Effect.onExit((exit) => {
          if (Exit.isFailure(exit)) {
            configurationIds.delete(key);
          }
          return Deferred.done(deferred, exit);
        }),
      );
    });
  });
}

function getFlowsPortalConfigurationId({
  priceIds,
  currentPriceId,
}: {
  priceIds: string[];
  currentPriceId: string;
}) {
  const priceKey = portalConfigPriceKey(priceIds);
  return memoiseConfigurationId(
    `flows:${priceKey}`,
    Effect.gen(function* () {
      const existing = yield* findConfigurationByMetadata({
        purpose: PORTAL_CONFIG_PURPOSE.flows,
        prices: priceKey,
      });
      if (existing) {
        return existing;
      }
      return (yield* createFlowsConfiguration({ priceIds, currentPriceId })).id;
    }),
  );
}

function getAccountPortalConfigurationId() {
  return memoiseConfigurationId(
    `account:${ACCOUNT_PORTAL_CONFIG_VERSION}`,
    Effect.gen(function* () {
      const existing = yield* findConfigurationByMetadata({
        purpose: PORTAL_CONFIG_PURPOSE.account,
        version: ACCOUNT_PORTAL_CONFIG_VERSION,
      });
      if (existing) {
        return existing;
      }
      return (yield* createAccountConfiguration()).id;
    }),
  );
}

function billingReturnUrl(flow: BillingReturnFlow) {
  return absoluteUrl("/api/stripe/return", { flow });
}

/**
 * Creates a billing portal session deep-linked to the confirmation screen for
 * a specific change to the subscription's single item: a new quantity, a new
 * price, or both. The configuration only lists the subscriber's own price
 * set, so an early supporter can never be moved onto a current price here.
 * The subscriber's own current price is always included even when it's
 * neither the current nor early supporter price (a legacy tail price):
 * Stripe's subscription_update_confirm requires the item's current price to
 * be in the configuration's product price list, or the flow fails outright.
 * Where it shares a product and interval with a price in the set, it takes
 * that price's place (see groupPortalPricesByProduct).
 */
export const createStripeSubscriptionUpdateConfirmation = Effect.fn(
  "billing.createStripeSubscriptionUpdateConfirmation",
)(
  function* ({
    customerId,
    subscriptionId,
    subscriptionItemId,
    priceSetIds,
    currentPriceId,
    item,
    returnFlow,
  }: {
    customerId: string;
    subscriptionId: string;
    subscriptionItemId: string;
    priceSetIds: string[];
    currentPriceId: string;
    item: { quantity?: number; price?: string };
    returnFlow: BillingReturnFlow;
  }) {
    const stripe = yield* StripeClient;
    const configurationId = yield* getFlowsPortalConfigurationId({
      priceIds: [...priceSetIds, currentPriceId],
      currentPriceId,
    });

    const portalSession = yield* stripe.request((client) =>
      client.billingPortal.sessions.create({
        customer: customerId,
        configuration: configurationId,
        return_url: absoluteUrl("/settings/billing"),
        flow_data: {
          type: "subscription_update_confirm",
          subscription_update_confirm: {
            subscription: subscriptionId,
            items: [{ id: subscriptionItemId, ...item }],
          },
          after_completion: {
            type: "redirect",
            redirect: { return_url: billingReturnUrl(returnFlow) },
          },
        },
      }),
    );

    return portalSession.url;
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

const cancellationFeedback = {
  one_off_event: "unused",
  not_using: "unused",
  too_expensive: "too_expensive",
  missing_features: "missing_features",
  switched_service: "switched_service",
  other: "other",
} satisfies Record<
  CancellationReason,
  Stripe.SubscriptionUpdateParams.CancellationDetails.Feedback
>;

// The reason goes to Stripe's feedback so ChartMogul keeps reporting it; the
// finer reason rides in metadata, which Stripe's fixed list cannot carry.
// Stripe is the source of truth; the row is written too so the page shows
// "Ends" as soon as the action returns.
export const scheduleSubscriptionCancellation = Effect.fn(
  "billing.scheduleSubscriptionCancellation",
)(
  function* ({
    subscriptionId,
    reason,
    comment,
  }: {
    subscriptionId: string;
    reason: CancellationReason;
    comment?: string;
  }) {
    const { client: db } = yield* Database;

    const stripe = yield* StripeClient;
    yield* stripe.request((client) =>
      client.subscriptions.update(subscriptionId, {
        cancel_at_period_end: true,
        cancellation_details: {
          feedback: cancellationFeedback[reason],
          comment: comment ?? "",
        },
        metadata: { cancelReason: reason },
      }),
    );
    yield* fromPrisma(() =>
      db.subscription.update({
        where: { id: subscriptionId },
        data: { cancelAtPeriodEnd: true },
      }),
    );
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

/**
 * The account portal: invoices, payment methods, billing address and tax id.
 * Its configuration disables every subscription control, so the plan can only
 * be changed from our own card.
 */
export const createAccountPortalSession = Effect.fn(
  "billing.createAccountPortalSession",
)(
  function* ({ customerId }: { customerId: string }) {
    const stripe = yield* StripeClient;
    const configuration = yield* getAccountPortalConfigurationId();
    const session = yield* stripe.request((client) =>
      client.billingPortal.sessions.create({
        customer: customerId,
        configuration,
        return_url: absoluteUrl("/settings/billing"),
      }),
    );
    return session.url;
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

export const createPaymentMethodUpdateSession = Effect.fn(
  "billing.createPaymentMethodUpdateSession",
)(
  function* ({ customerId }: { customerId: string }) {
    const stripe = yield* StripeClient;
    const configuration = yield* getAccountPortalConfigurationId();
    const session = yield* stripe.request((client) =>
      client.billingPortal.sessions.create({
        customer: customerId,
        configuration,
        return_url: absoluteUrl("/settings/billing"),
        flow_data: {
          type: "payment_method_update",
          after_completion: {
            type: "redirect",
            redirect: { return_url: billingReturnUrl("payment_method") },
          },
        },
      }),
    );
    return session.url;
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

// Stripe is the source of truth and the webhook writes the same value, but
// the page re-renders as soon as the action returns, so the row is updated
// here too rather than showing "Ends" for a few seconds after resuming.
export const resumeSubscriptionRenewal = Effect.fn(
  "billing.resumeSubscriptionRenewal",
)(
  function* ({ subscriptionId }: { subscriptionId: string }) {
    const { client: db } = yield* Database;

    const stripe = yield* StripeClient;
    yield* stripe.request((client) =>
      client.subscriptions.update(subscriptionId, {
        cancel_at_period_end: false,
        cancellation_details: { feedback: "", comment: "" },
        metadata: { cancelReason: "" },
      }),
    );
    yield* fromPrisma(() =>
      db.subscription.update({
        where: { id: subscriptionId },
        data: { cancelAtPeriodEnd: false },
      }),
    );
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

const findActiveSubscriptionIds = Effect.fnUntraced(function* (userId: string) {
  const { client: db } = yield* Database;

  return yield* fromPrisma(() =>
    db.subscription.findMany({
      where: { userId, active: true },
      select: { id: true },
    }),
  );
});

// Scheduling an account deletion must guarantee no further charges without
// destroying anything: cancel_at_period_end stops the renewal while keeping
// the paid-for time, and is reversible if the deletion is cancelled.
// Database state syncs via the customer.subscription.updated webhook.
const setUserSubscriptionRenewals = Effect.fnUntraced(function* ({
  userId,
  cancelAtPeriodEnd,
}: {
  userId: string;
  cancelAtPeriodEnd: boolean;
}) {
  if (!isBillingEnabled) {
    return 0;
  }

  const subscriptions = yield* findActiveSubscriptionIds(userId);

  if (subscriptions.length === 0) {
    return 0;
  }

  const stripe = yield* StripeClient;

  for (const subscription of subscriptions) {
    yield* stripe
      .request((client) =>
        client.subscriptions.update(subscription.id, {
          cancel_at_period_end: cancelAtPeriodEnd,
        }),
      )
      .pipe(
        Effect.asVoid,
        // Already gone in Stripe: nothing left to do.
        Effect.catchIf(
          (error) => isStripeResourceMissingError(error.cause),
          () => Effect.void,
        ),
      );
  }

  return subscriptions.length;
});

export const stopUserSubscriptionRenewals = Effect.fn(
  "billing.stopUserSubscriptionRenewals",
)(
  function* ({ userId }: { userId: string }) {
    return yield* setUserSubscriptionRenewals({
      userId,
      cancelAtPeriodEnd: true,
    });
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

export const resumeUserSubscriptionRenewals = Effect.fn(
  "billing.resumeUserSubscriptionRenewals",
)(
  function* ({ userId }: { userId: string }) {
    return yield* setUserSubscriptionRenewals({
      userId,
      cancelAtPeriodEnd: false,
    });
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

// Database state (subscription row, space tier) is synced by the
// customer.subscription.deleted webhook, the same path portal
// cancellations take.
export const cancelUserSubscriptions = Effect.fn(
  "billing.cancelUserSubscriptions",
)(
  function* ({ userId }: { userId: string }) {
    if (!isBillingEnabled) {
      return;
    }

    const subscriptions = yield* findActiveSubscriptionIds(userId);

    if (subscriptions.length === 0) {
      return;
    }

    const stripe = yield* StripeClient;

    for (const subscription of subscriptions) {
      yield* stripe
        .request((client) => client.subscriptions.cancel(subscription.id))
        .pipe(
          Effect.asVoid,
          // Already gone in Stripe: nothing left to do.
          Effect.catchIf(
            (error) => isStripeResourceMissingError(error.cause),
            () => Effect.void,
          ),
        );
    }
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

export const deleteStripeCustomer = Effect.fn("billing.deleteStripeCustomer")(
  function* ({ customerId }: { customerId: string }) {
    if (!isBillingEnabled) {
      return;
    }

    const stripe = yield* StripeClient;
    yield* stripe
      .request((client) => client.customers.del(customerId))
      .pipe(
        Effect.asVoid,
        // Already gone in Stripe: nothing left to do.
        Effect.catchIf(
          (error) => isStripeResourceMissingError(error.cause),
          () => Effect.void,
        ),
      );
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);
