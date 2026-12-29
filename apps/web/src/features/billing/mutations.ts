import "server-only";

import type { Stripe } from "@rallly/billing";
import {
  ACCOUNT_PORTAL_CONFIG_VERSION,
  PORTAL_CONFIG_PURPOSE,
  portalConfigPriceKey,
} from "@rallly/billing/lib/portal";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { Cause, Clock, Data, Deferred, Effect, Exit } from "effect";
import { isBillingEnabled } from "@/features/billing/constants";
import type {
  BillingChange,
  BillingReturnFlow,
  CancellationReason,
  SubscriptionStatus,
} from "@/features/billing/schema";
import type { StripeRequestError } from "@/features/billing/service";
import { StripeClient } from "@/features/billing/service";
import type {
  BillingChangeError,
  BillingChangePrices,
  ChangeableSubscription,
} from "@/features/billing/utils";
import {
  buildSubscriptionUpdate,
  getBillingRevision,
  getEndingApiPollLimit,
  getRetainedApiPollTier,
  getUpdatePriceIds,
  getUpgradeBaseTier,
  groupPortalPricesByProduct,
  isStripeRequestRejected,
  isStripeResourceMissingError,
  requireApiPollAddonPrices,
  toBillingSnapshot,
} from "@/features/billing/utils";
import {
  isSubscriptionActive,
  toDate,
  toSubscriptionRow,
} from "@/features/billing/webhook/utils";
import { query, transaction, txQuery } from "@/lib/effect/db";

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
    yield* query((db) =>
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
    const stripe = yield* StripeClient;
    yield* stripe.request((client) =>
      client.subscriptions.update(subscriptionId, {
        cancel_at_period_end: false,
        cancellation_details: { feedback: "", comment: "" },
        metadata: { cancelReason: "" },
      }),
    );
    yield* query((db) =>
      db.subscription.update({
        where: { id: subscriptionId },
        data: { cancelAtPeriodEnd: false },
      }),
    );
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

const findActiveSubscriptionIds = Effect.fnUntraced(function* (userId: string) {
  return yield* query((db) =>
    db.subscription.findMany({
      where: { userId, active: true },
      select: { id: true },
    }),
  );
});

// Restores the renewals that scheduling an account deletion used to stop, for
// accounts scheduled before deletion became immediate. Database state syncs
// via the customer.subscription.updated webhook.
export const resumeUserSubscriptionRenewals = Effect.fn(
  "billing.resumeUserSubscriptionRenewals",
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
        .request((client) =>
          client.subscriptions.update(subscription.id, {
            cancel_at_period_end: false,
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

/**
 * Makes writes to one space's subscriptions run one at a time. Must be the
 * first query of the transaction, so everything after it sees what the
 * previous write committed. Returns false when the space was deleted after
 * the caller's existence check (account deletion cancels the subscription in
 * Stripe and then cascades the space, racing the webhook).
 */
export const lockSpaceSubscriptions = Effect.fn(
  "billing.lockSpaceSubscriptions",
)(function* (spaceId: string) {
  // NO KEY, so rows that reference the space can still be inserted meanwhile
  const spaces = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM spaces WHERE id = ${spaceId} FOR NO KEY UPDATE
    `,
  );
  return spaces.length > 0;
});

/**
 * Forgets a retained tier once the subscription is in a later period than the
 * one it was paid for in. Runs with every write of `periodEnd`, because a
 * switch to yearly ends the monthly period early whoever saves it: the app, or
 * the webhook after the owner pays the invoice. An unpaid switch does not move
 * the period.
 */
export const clearEndedRetainedTier = Effect.fn(
  "billing.clearEndedRetainedTier",
)(function* (subscriptionId: string, periodEnd: Date) {
  yield* txQuery((tx) =>
    tx.subscription.updateMany({
      where: { id: subscriptionId, apiPollRetainedUntil: { lt: periodEnd } },
      data: { apiPollRetainedTier: null, apiPollRetainedUntil: null },
    }),
  );
});

const STRIPE_TIMEOUT_MS = 20_000;

/**
 * The subscription as Stripe has it now, with when the fetch started and was
 * answered. Stripe read it somewhere in between, so of two fetches only ones
 * that do not overlap have a known order.
 */
export const fetchStripeSubscription = Effect.fn(
  "billing.fetchStripeSubscription",
)(function* (subscriptionId: string) {
  const stripe = yield* StripeClient;
  const startedAt = new Date(yield* Clock.currentTimeMillis);
  const subscription = yield* stripe.request((client) =>
    client.subscriptions.retrieve(
      subscriptionId,
      { expand: ["items.data.price.currency_options"] },
      { timeout: STRIPE_TIMEOUT_MS },
    ),
  );
  const answeredAt = new Date(yield* Clock.currentTimeMillis);
  return { subscription, startedAt, answeredAt };
});

/**
 * The change does nothing, has no price in the subscription's currency, or
 * was confirmed against a subscription that has changed since.
 */
export class BillingChangeRejected extends Data.TaggedError(
  "BillingChangeRejected",
)<{ reason: BillingChangeError["error"] | "conflict" }> {}

/**
 * The amount the owner confirmed was worked out too long ago to charge, or
 * from prices that have been replaced since.
 */
export class BillingPreviewExpired extends Data.TaggedError(
  "BillingPreviewExpired",
) {}

type BillingChangeInput = {
  subscription: ChangeableSubscription & {
    id: string;
    status: SubscriptionStatus;
    cancelAtPeriodEnd: boolean;
    discountPercentOff: number | null;
    discountAmountOff: number | null;
  };
  change: BillingChange;
  prices: BillingChangePrices;
};

const requireSubscriptionUpdate = Effect.fnUntraced(function* (
  input: Parameters<typeof buildSubscriptionUpdate>[0],
) {
  const update = buildSubscriptionUpdate(input);
  if ("error" in update) {
    return yield* new BillingChangeRejected({ reason: update.error });
  }
  return update;
});

/**
 * What an update that invoices at once charges, and the credit it needs.
 *
 * Stripe prorates an upgrade from the item's current price. After a downgrade
 * that is lower than what was paid for this period, so the invoice gets a
 * line that takes off the difference (see `getUpgradeBaseTier`). It is one
 * update either way, so a declined payment leaves nothing to undo.
 */
const quoteSubscriptionUpdate = Effect.fnUntraced(function* ({
  subscription,
  change,
  prices,
  update,
  prorationDate,
  now,
}: BillingChangeInput & {
  update: Stripe.SubscriptionUpdateParams;
  /** The same for every invoice, so their amounts subtract exactly. */
  prorationDate: number;
  now: Date;
}) {
  const stripe = yield* StripeClient;
  const previewInvoice = (items: Stripe.SubscriptionUpdateParams.Item[]) =>
    stripe.request((client) =>
      client.invoices.retrieveUpcoming(
        {
          subscription: subscription.id,
          subscription_items: items,
          subscription_proration_behavior: "always_invoice",
          subscription_proration_date: prorationDate,
        },
        { timeout: STRIPE_TIMEOUT_MS },
      ),
    );

  const baseTier = getUpgradeBaseTier({
    subscription,
    change,
    prices: prices.apiPollAddon,
    now,
  });

  if (!baseTier) {
    const invoice = yield* previewInvoice(update.items ?? []);
    return {
      amountDue: invoice.amount_due,
      currency: invoice.currency,
      credit: null,
    };
  }

  const toBase = yield* requireSubscriptionUpdate({
    subscription,
    change: { type: "api_tier", tier: baseTier },
    prices,
    now,
  });
  const [target, base] = yield* Effect.all(
    [previewInvoice(update.items ?? []), previewInvoice(toBase.items ?? [])],
    { concurrency: "unbounded" },
  );

  // Not positive when a discount that started since outweighs the difference
  if (base.subtotal <= 0) {
    return {
      amountDue: target.amount_due,
      currency: target.currency,
      credit: null,
    };
  }

  const basePrice = yield* stripe.request((client) =>
    client.prices.retrieve(
      requireApiPollAddonPrices(prices)[baseTier][
        subscription.interval === "year" ? "yearly" : "monthly"
      ].id,
      { timeout: STRIPE_TIMEOUT_MS },
    ),
  );
  // Prorated amounts already have a percentage discount taken off, but Stripe
  // applies it to the credit line again, so the line is scaled up to match.
  const percentOff = target.discount?.coupon.percent_off ?? 0;
  const credit: Stripe.SubscriptionUpdateParams = {
    add_invoice_items: [
      {
        price_data: {
          currency: target.currency,
          product:
            typeof basePrice.product === "string"
              ? basePrice.product
              : basePrice.product.id,
          unit_amount: -Math.round(base.subtotal / (1 - percentOff / 100)),
          ...(basePrice.tax_behavior
            ? { tax_behavior: basePrice.tax_behavior }
            : {}),
        },
        quantity: 1,
      },
    ],
  };

  return {
    // Totals leave out the customer's balance, which the invoice uses once
    amountDue: Math.max(0, target.total - base.total + target.starting_balance),
    currency: target.currency,
    credit,
  };
});

function getHostedInvoiceUrl(invoice: Stripe.Subscription["latest_invoice"]) {
  return invoice && typeof invoice !== "string"
    ? (invoice.hosted_invoice_url ?? null)
    : null;
}

/**
 * An earlier change that still waits for its payment. Stripe voids that
 * invoice when the subscription changes again.
 */
const findPendingPayment = Effect.fnUntraced(function* (
  subscriptionId: string,
) {
  const stripe = yield* StripeClient;
  const subscription = yield* stripe.request((client) =>
    client.subscriptions.retrieve(
      subscriptionId,
      { expand: ["latest_invoice"] },
      { timeout: STRIPE_TIMEOUT_MS },
    ),
  );
  return subscription.pending_update
    ? { paymentUrl: getHostedInvoiceUrl(subscription.latest_invoice) }
    : null;
});

/**
 * What confirming a billing change charges now, in minor units, and what the
 * owner loses by confirming it.
 */
export const previewBillingChange = Effect.fn("billing.previewBillingChange")(
  function* ({
    subscription,
    change,
    prices,
    quotaOverride,
  }: BillingChangeInput & { quotaOverride: number | null }) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const prorationDate = Math.floor(now.getTime() / 1000);
    const update = yield* requireSubscriptionUpdate({
      subscription,
      change,
      prices,
      now,
    });

    const quote =
      update.proration_behavior === "none"
        ? Effect.succeed({ amountDue: 0, currency: subscription.currency })
        : quoteSubscriptionUpdate({
            subscription,
            change,
            prices,
            update,
            prorationDate,
            now,
          });
    const [{ amountDue, currency }, pendingPayment] = yield* Effect.all(
      [quote, findPendingPayment(subscription.id)],
      { concurrency: "unbounded" },
    );
    return {
      amountDue,
      currency,
      prorationDate,
      priceIds: getUpdatePriceIds({
        subscription,
        change,
        prices: prices.apiPollAddon,
        update,
        now,
      }),
      pendingPayment,
      endingApiPollLimit: getEndingApiPollLimit({
        subscription,
        change,
        prices: prices.apiPollAddon,
        quotaOverride,
        now,
      }),
    };
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

/** Stripe may or may not have made the change; `cause` is the Stripe error. */
class ChangeOutcomeUnknown extends Data.TaggedError("ChangeOutcomeUnknown")<{
  cause: unknown;
}> {}

const updateStripeSubscription = Effect.fnUntraced(function* (
  subscriptionId: string,
  update: Stripe.SubscriptionUpdateParams,
) {
  const stripe = yield* StripeClient;
  return yield* stripe
    .request((client) =>
      client.subscriptions.update(
        subscriptionId,
        {
          ...update,
          expand: ["latest_invoice", "items.data.price.currency_options"],
        },
        // Retries carry one idempotency key, so a change whose answer was
        // lost is reported by the retry instead of being made twice.
        { timeout: STRIPE_TIMEOUT_MS, maxNetworkRetries: 2 },
      ),
    )
    .pipe(
      Effect.catchTag("StripeRequestError", (error) =>
        Effect.fail(
          isStripeRequestRejected(error.cause)
            ? error
            : new ChangeOutcomeUnknown({ cause: error.cause }),
        ),
      ),
    );
});

// Longer than a change can take with every retry used, and than the server
// function making it can run.
const CHANGE_LOCK_MS = 5 * 60_000;

/**
 * Runs a change while no other change to the subscription can start. The
 * claim also checks that the row still holds what the caller read, so the
 * caller's checks and the amount the owner confirmed are still right.
 * A database transaction cannot do this: Stripe is called in between.
 *
 * When Stripe's answer never came the claim is left to expire, because Stripe
 * may still make the change. After any other failure the next change can start:
 * it compares the row with Stripe first (see `requireRowMatchesStripe`).
 */
function withChangeLock<A, E, R>(
  subscription: BillingChangeInput["subscription"],
  effect: Effect.Effect<A, E, R>,
) {
  const claim = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const lockedUntil = new Date(now + CHANGE_LOCK_MS);
    const { count } = yield* query((db) =>
      db.subscription.updateMany({
        where: {
          ...toBillingSnapshot(subscription),
          active: true,
          OR: [
            { changeLockedUntil: null },
            { changeLockedUntil: { lt: new Date(now) } },
          ],
        },
        data: { changeLockedUntil: lockedUntil },
      }),
    );
    if (count === 0) {
      return yield* new BillingChangeRejected({ reason: "conflict" });
    }
    return lockedUntil;
  });

  return Effect.acquireUseRelease(
    claim,
    () => effect,
    (lockedUntil, exit) =>
      Exit.isFailure(exit) &&
      Cause.squash(exit.cause) instanceof ChangeOutcomeUnknown
        ? Effect.void
        : // A failed release must not hide a paid change; the claim expires.
          query((db) =>
            db.subscription.updateMany({
              where: { id: subscription.id, changeLockedUntil: lockedUntil },
              data: { changeLockedUntil: null },
            }),
          ).pipe(Effect.ignore),
  );
}

/** What Stripe decides about a row; the retained tier is ours. */
function toStripeColumns(subscription: Stripe.Subscription) {
  return {
    ...toSubscriptionRow(subscription),
    status: subscription.status,
    active: isSubscriptionActive(subscription),
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    periodStart: toDate(subscription.current_period_start),
    periodEnd: toDate(subscription.current_period_end),
  };
}

const MAX_SAVE_ATTEMPTS = 4;

/**
 * Writes Stripe's answer to the row. When a webhook saved the subscription
 * after the request started, either could be the newer, so it is fetched
 * again. If that keeps happening the webhooks are left to save it.
 */
const saveStripeSubscription = Effect.fnUntraced(function* ({
  spaceId,
  ...answer
}: {
  spaceId: string;
  subscription: Stripe.Subscription;
  startedAt: Date;
  answeredAt: Date;
}) {
  let latest = answer;
  for (let attempt = 1; attempt <= MAX_SAVE_ATTEMPTS; attempt++) {
    const { subscription, startedAt, answeredAt } = latest;
    const settled = yield* transaction(
      Effect.gen(function* () {
        if (!(yield* lockSpaceSubscriptions(spaceId))) {
          return true;
        }
        const { count } = yield* txQuery((tx) =>
          tx.subscription.updateMany({
            where: {
              id: subscription.id,
              OR: [{ syncedAt: null }, { syncedAt: { lt: startedAt } }],
            },
            data: {
              ...toStripeColumns(subscription),
              syncedAt: answeredAt,
            },
          }),
        );
        if (count === 0) {
          return false;
        }
        yield* clearEndedRetainedTier(
          subscription.id,
          toDate(subscription.current_period_end),
        );
        return true;
      }),
    );
    if (settled || attempt === MAX_SAVE_ATTEMPTS) {
      return;
    }
    latest = yield* fetchStripeSubscription(subscription.id);
  }
});

/**
 * Refuses a change to a row that is behind Stripe, after bringing it up to
 * date. A paid change whose answer or save was lost leaves such a row until
 * its webhook arrives, and a change worked out from it could undo what was
 * paid for without retaining it.
 */
const requireRowMatchesStripe = Effect.fnUntraced(function* ({
  spaceId,
  subscription,
}: Pick<BillingChangeInput, "subscription"> & { spaceId: string }) {
  const latest = yield* fetchStripeSubscription(subscription.id);
  const current = { ...subscription, ...toStripeColumns(latest.subscription) };
  if (getBillingRevision(current) !== getBillingRevision(subscription)) {
    yield* saveStripeSubscription({ spaceId, ...latest });
    return yield* new BillingChangeRejected({ reason: "conflict" });
  }
});

// The date decides the amount and comes from the browser, so it may only be as
// old as an open dialog, and no newer than the clocks of two servers differ.
const PREVIEW_MAX_AGE_SECONDS = 60 * 60;
const CLOCK_SKEW_SECONDS = 60;

const requireRecentPreview = Effect.fnUntraced(function* (
  prorationDate: number,
) {
  const age = (yield* Clock.currentTimeMillis) / 1000 - prorationDate;
  if (age > PREVIEW_MAX_AGE_SECONDS || age < -CLOCK_SKEW_SECONDS) {
    return yield* new BillingPreviewExpired();
  }
});

type ConfirmedBillingChangeInput = BillingChangeInput & {
  spaceId: string;
  /** From the preview, in Unix seconds. */
  prorationDate: number;
  /** From the preview, see `getUpdatePriceIds`. */
  priceIds: string[];
};

const changeSubscription = Effect.fnUntraced(function* ({
  spaceId,
  subscription,
  change,
  prices,
  prorationDate,
  priceIds,
}: ConfirmedBillingChangeInput) {
  const now = new Date(yield* Clock.currentTimeMillis);
  const update = yield* requireSubscriptionUpdate({
    subscription,
    change,
    prices,
    now,
  });

  const currentPriceIds = getUpdatePriceIds({
    subscription,
    change,
    prices: prices.apiPollAddon,
    update,
    now,
  });
  if (currentPriceIds.join() !== priceIds.join()) {
    return yield* new BillingPreviewExpired();
  }

  yield* requireRowMatchesStripe({ spaceId, subscription });

  // Written before Stripe hears of the downgrade, so neither the webhook nor
  // a crash in between can drop a limit that is already paid for. If Stripe
  // then refuses, the row retains the tier the space still has.
  const retained = getRetainedApiPollTier({
    subscription,
    change,
    prices: prices.apiPollAddon,
    now,
  });
  if (retained) {
    yield* query((db) =>
      db.subscription.update({
        where: { id: subscription.id },
        data: retained,
      }),
    );
  }

  const isUpgradeFromRetained =
    getUpgradeBaseTier({
      subscription,
      change,
      prices: prices.apiPollAddon,
      now,
    }) !== null;
  const { credit } = isUpgradeFromRetained
    ? yield* quoteSubscriptionUpdate({
        subscription,
        change,
        prices,
        update,
        prorationDate,
        now,
      })
    : { credit: null };
  const startedAt = new Date(yield* Clock.currentTimeMillis);
  const updated = yield* updateStripeSubscription(subscription.id, {
    ...update,
    ...(update.proration_behavior === "none"
      ? {}
      : { proration_date: prorationDate }),
    ...credit,
  });

  if (updated.pending_update) {
    return {
      ok: false as const,
      reason: "payment_failed" as const,
      paymentUrl: getHostedInvoiceUrl(updated.latest_invoice),
    };
  }

  yield* saveStripeSubscription({
    spaceId,
    subscription: updated,
    startedAt,
    answeredAt: new Date(yield* Clock.currentTimeMillis),
  });

  return { ok: true as const };
});

/**
 * Applies a billing change in Stripe and writes the result to the row, so the
 * new limit holds without waiting for the webhook. When the payment does not
 * go through, Stripe keeps the subscription as it was and `paymentUrl` is
 * where the owner can pay the invoice, which then applies the change.
 */
export const applyBillingChange = Effect.fn("billing.applyBillingChange")(
  function* (input: ConfirmedBillingChangeInput) {
    yield* requireRecentPreview(input.prorationDate);
    return yield* withChangeLock(input.subscription, changeSubscription(input));
  },
  Effect.catchTags({
    StripeRequestError: (error) => Effect.die(error.cause),
    ChangeOutcomeUnknown: (error) => Effect.die(error.cause),
  }),
);
