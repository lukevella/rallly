import type { PricingData, ProPrice, Stripe } from "@rallly/billing";
import type { ApiPollTier } from "@rallly/billing/pricing";
import { API_POLL_TIERS, apiPollTierLimits } from "@rallly/billing/pricing";
import { isBillingEnabled } from "@/features/billing/constants";
import type {
  BillingChange,
  BillingInterval,
  SubscriptionStatus,
} from "@/features/billing/schema";
import type { SpaceTier } from "@/features/space/schema";

/**
 * The tier a space's paid features are gated on. Without billing there is
 * nothing to pay for, so every space has every paid feature regardless of
 * what the row says. This is the only place that rule is derived.
 */
export function resolveSpaceTier(storedTier: SpaceTier): SpaceTier {
  return isBillingEnabled ? storedTier : "pro";
}

export function isStripeErrorCode(error: unknown, code: string) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

export function isStripeResourceMissingError(error: unknown) {
  return isStripeErrorCode(error, "resource_missing");
}

/**
 * Stripe answered and refused the request, so it changed nothing. False for a
 * timeout, a dropped connection or a 5xx, where it may have, and for a 409,
 * where an earlier attempt at the same request may still be running.
 */
export function isStripeRequestRejected(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { statusCode } = error as { statusCode?: unknown };
  return (
    typeof statusCode === "number" &&
    statusCode >= 400 &&
    statusCode < 500 &&
    statusCode !== 409
  );
}

/**
 * Stripe rejects a checkout currency that conflicts with what the customer
 * already has open in another one as an invalid request with no code and no
 * param. An invalid request that names either is about something else, such
 * as a price that lacks the currency.
 */
export function isStripeCurrencyConflictError(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { rawType, code, param } = error as {
    rawType?: unknown;
    code?: unknown;
    param?: unknown;
  };
  return rawType === "invalid_request_error" && code == null && param == null;
}

type PricingLike = Pick<PricingData, "monthly" | "yearly" | "earlySupporter">;

/**
 * A subscriber whose price is not one of the two current list prices keeps
 * that price for life. Only meaningful once the early supporter prices exist
 * in Stripe; before the rollout everyone is on a current price by definition.
 */
export function isEarlySupporter({
  priceId,
  pricing,
}: {
  priceId: string;
  pricing: PricingLike | null;
}) {
  if (!pricing?.earlySupporter) {
    return false;
  }
  return priceId !== pricing.monthly.id && priceId !== pricing.yearly.id;
}

/**
 * Groups the prices a billing portal configuration lists by product. Stripe
 * rejects two prices with the same interval under one product, and a legacy
 * subscriber's own price must be listed for the confirmation flow to accept
 * their item, so it takes the place of the set's price for that interval.
 */
export function groupPortalPricesByProduct({
  prices,
  currentPriceId,
}: {
  prices: Array<{ id: string; product: string; interval: string | null }>;
  currentPriceId: string;
}) {
  const current = prices.find((price) => price.id === currentPriceId);
  const pricesByProduct = new Map<string, string[]>();
  for (const price of prices) {
    const displaced =
      current !== undefined &&
      price.id !== current.id &&
      price.product === current.product &&
      price.interval === current.interval;
    const listed = pricesByProduct.get(price.product) ?? [];
    if (displaced || listed.includes(price.id)) {
      continue;
    }
    pricesByProduct.set(price.product, [...listed, price.id]);
  }
  return pricesByProduct;
}

/** The monthly/yearly pair a subscriber may move between without repricing. */
export function resolvePriceSet({
  earlySupporter,
  pricing,
}: {
  earlySupporter: boolean;
  pricing: PricingLike;
}): { monthly: ProPrice; yearly: ProPrice } {
  if (earlySupporter && pricing.earlySupporter) {
    return pricing.earlySupporter;
  }
  return { monthly: pricing.monthly, yearly: pricing.yearly };
}

/**
 * A subscription that renews and can therefore change billing interval.
 * `past_due` is stored as active (Stripe keeps retrying), but its next
 * invoice is unpaid, so a plan change there would compound the problem.
 */
export function canChangeBillingInterval(subscription: {
  active: boolean;
  status: SubscriptionStatus;
  cancelAtPeriodEnd: boolean;
  interval: BillingInterval;
}) {
  return (
    subscription.active &&
    (subscription.status === "active" || subscription.status === "trialing") &&
    !subscription.cancelAtPeriodEnd &&
    // Yearly to monthly would need a schedule to let the paid year run out.
    subscription.interval === "month"
  );
}

/**
 * Whether seat and interval changes go through our own preview and confirm
 * dialog instead of the Stripe portal, which rejects a subscription with two
 * items. The only place that decides between the two.
 */
export function changesBillingInApp(subscription: {
  apiAddonItemId: string | null;
}) {
  return subscription.apiAddonItemId !== null;
}

export type ApiPollTierChange = "none" | "upgrade" | "restore" | "downgrade";

const tierLimit = (tier: ApiPollTier | null) =>
  tier ? apiPollTierLimits[tier] : 0;

/**
 * A downgrade keeps the old tier until renewal without a refund, so moving
 * back up to anything at or below that retained tier is already paid for.
 * `null` is no add-on.
 */
export function classifyApiPollTierChange({
  currentTier,
  retainedTier,
  retainedUntil,
  targetTier,
  now,
}: {
  currentTier: ApiPollTier | null;
  retainedTier: ApiPollTier | null;
  retainedUntil: Date | null;
  targetTier: ApiPollTier | null;
  now: Date;
}): ApiPollTierChange {
  if (targetTier === currentTier) {
    return "none";
  }
  const target = tierLimit(targetTier);
  if (target < tierLimit(currentTier)) {
    return "downgrade";
  }
  const paidUpTo =
    retainedUntil && retainedUntil > now ? tierLimit(retainedTier) : 0;
  return target <= paidUpTo ? "restore" : "upgrade";
}

type ApiPollTierSubscription = {
  active: boolean;
  status: SubscriptionStatus;
  cancelAtPeriodEnd: boolean;
};

/** Why the subscription cannot change its API add-on, or null when it can. */
export function getApiPollTierUnavailableReason(
  subscription: ApiPollTierSubscription | null,
) {
  if (!subscription?.active) {
    return "no_subscription" as const;
  }
  if (subscription.status !== "active" && subscription.status !== "trialing") {
    return "payment_due" as const;
  }
  return subscription.cancelAtPeriodEnd ? ("cancelling" as const) : null;
}

export function canChangeApiPollTier(subscription: ApiPollTierSubscription) {
  return getApiPollTierUnavailableReason(subscription) === null;
}

type ApiPollAddonPrices = Record<
  ApiPollTier,
  { monthly: ProPrice; yearly: ProPrice }
>;

export type BillingChangePrices = {
  pro: PricingLike;
  /** Null when the change does not need them (see `needsApiPollAddonPrices`). */
  apiPollAddon: ApiPollAddonPrices | null;
};

/** Reading the add-on prices throws while they do not exist in Stripe. */
export function needsApiPollAddonPrices({
  subscription,
  change,
}: {
  subscription: { apiAddonItemId: string | null };
  change: BillingChange;
}) {
  return (
    change.type === "api_tier" ||
    (change.type === "interval" && subscription.apiAddonItemId !== null)
  );
}

export function requireApiPollAddonPrices(prices: BillingChangePrices) {
  if (!prices.apiPollAddon) {
    throw new Error("This billing change needs the API add-on prices");
  }
  return prices.apiPollAddon;
}

/** The parts of a stored subscription that decide what a change costs. */
export type ChangeableSubscription = {
  currency: string;
  interval: BillingInterval;
  quantity: number;
  priceId: string;
  subscriptionItemId: string;
  apiAddonItemId: string | null;
  apiAddonPriceId: string | null;
  apiAddonTier: ApiPollTier | null;
  apiPollRetainedTier: ApiPollTier | null;
  apiPollRetainedUntil: Date | null;
  periodEnd: Date;
};

/** The columns that say what a subscription is, costs and has paid for. */
export function toBillingSnapshot(
  subscription: ChangeableSubscription & {
    id: string;
    status: SubscriptionStatus;
    cancelAtPeriodEnd: boolean;
    discountPercentOff: number | null;
    discountAmountOff: number | null;
  },
) {
  return {
    id: subscription.id,
    status: subscription.status,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    quantity: subscription.quantity,
    interval: subscription.interval,
    priceId: subscription.priceId,
    discountPercentOff: subscription.discountPercentOff,
    discountAmountOff: subscription.discountAmountOff,
    periodEnd: subscription.periodEnd,
    apiAddonItemId: subscription.apiAddonItemId,
    apiAddonPriceId: subscription.apiAddonPriceId,
    apiPollRetainedTier: subscription.apiPollRetainedTier,
    apiPollRetainedUntil: subscription.apiPollRetainedUntil,
  };
}

/** Differs whenever the same change could cost or do something else. */
export function getBillingRevision(
  subscription: Parameters<typeof toBillingSnapshot>[0],
) {
  return JSON.stringify(Object.values(toBillingSnapshot(subscription)));
}

export type BillingChangeError = {
  error: "currency_unsupported" | "no_change";
};

/**
 * The stored tier, falling back to the price id for a row written before the
 * tier column existed.
 */
function findApiPollTier({
  tier,
  priceId,
  prices,
}: {
  tier: ApiPollTier | null;
  priceId: string | null;
  prices: ApiPollAddonPrices | null;
}) {
  return (
    tier ??
    API_POLL_TIERS.find(
      (candidate) =>
        prices?.[candidate].monthly.id === priceId ||
        prices?.[candidate].yearly.id === priceId,
    ) ??
    null
  );
}

/** The tier of the add-on item, or null when there is no add-on. */
export function getCurrentApiPollTier({
  subscription,
  prices,
}: {
  subscription: ChangeableSubscription;
  prices: ApiPollAddonPrices | null;
}) {
  return subscription.apiAddonItemId
    ? findApiPollTier({
        tier: subscription.apiAddonTier,
        priceId: subscription.apiAddonPriceId,
        prices,
      })
    : null;
}

/**
 * A retained tier was paid for up to the period end it was set at. Once the
 * period moves (renewal, or a switch to yearly) it covers none of it.
 */
function getPaidRetainedUntil(subscription: ChangeableSubscription) {
  return subscription.apiPollRetainedUntil &&
    subscription.apiPollRetainedUntil >= subscription.periodEnd
    ? subscription.apiPollRetainedUntil
    : null;
}

/**
 * The retained tier an upgrade must start from, or null when it starts from
 * the current one. Stripe prorates from the item's current price, which after
 * a downgrade is lower than what was paid for this period, so upgrading from
 * it would charge the gap a second time.
 */
export function getUpgradeBaseTier({
  subscription,
  change,
  prices,
  now,
}: {
  subscription: ChangeableSubscription;
  change: BillingChange;
  prices: ApiPollAddonPrices | null;
  now: Date;
}): ApiPollTier | null {
  const { apiPollRetainedTier: retainedTier } = subscription;
  if (change.type !== "api_tier" || !retainedTier) {
    return null;
  }
  const currentTier = getCurrentApiPollTier({ subscription, prices });
  const retainedUntil = getPaidRetainedUntil(subscription);
  const kind = classifyApiPollTierChange({
    currentTier,
    retainedTier,
    retainedUntil,
    targetTier: change.tier,
    now,
  });
  const isPaidFor = retainedUntil !== null && retainedUntil > now;
  return kind === "upgrade" &&
    isPaidFor &&
    tierLimit(retainedTier) > tierLimit(currentTier)
    ? retainedTier
    : null;
}

/**
 * The catalog prices that decide what an update charges: those it moves items
 * to, and the one an upgrade from a retained tier is credited from.
 */
export function getUpdatePriceIds({
  update,
  ...input
}: Parameters<typeof getUpgradeBaseTier>[0] & {
  update: Stripe.SubscriptionUpdateParams;
}) {
  const priceIds = (update.items ?? []).flatMap((item) => item.price ?? []);
  const baseTier = getUpgradeBaseTier(input);
  const basePrice =
    baseTier &&
    input.prices?.[baseTier][
      input.subscription.interval === "year" ? "yearly" : "monthly"
    ];
  return basePrice ? [...priceIds, basePrice.id] : priceIds;
}

/**
 * The retained columns a downgrade or removal writes: the higher of the tier
 * being left and one still retained from an earlier downgrade, until the
 * period already paid for ends. Null for any other change.
 */
export function getRetainedApiPollTier({
  subscription,
  change,
  prices,
  now,
}: {
  subscription: ChangeableSubscription;
  change: BillingChange;
  prices: ApiPollAddonPrices | null;
  now: Date;
}) {
  if (change.type !== "api_tier") {
    return null;
  }
  const currentTier = getCurrentApiPollTier({ subscription, prices });
  if (tierLimit(change.tier) >= tierLimit(currentTier)) {
    return null;
  }
  const retainedUntil = getPaidRetainedUntil(subscription);
  const keepsEarlier =
    retainedUntil !== null &&
    retainedUntil > now &&
    tierLimit(subscription.apiPollRetainedTier) > tierLimit(currentTier);
  return {
    apiPollRetainedTier: keepsEarlier
      ? subscription.apiPollRetainedTier
      : currentTier,
    apiPollRetainedUntil: subscription.periodEnd,
  };
}

/**
 * The higher limit from before a downgrade that a switch to yearly ends at
 * once, because it starts a new period. Null when nothing is lost.
 */
export function getEndingApiPollLimit({
  subscription,
  change,
  prices,
  quotaOverride,
  now,
}: {
  subscription: ChangeableSubscription;
  change: BillingChange;
  prices: ApiPollAddonPrices | null;
  /** The space's own limit, which no billing change ends. */
  quotaOverride: number | null;
  now: Date;
}) {
  const { apiPollRetainedTier, apiPollRetainedUntil } = subscription;
  if (
    change.type !== "interval" ||
    !apiPollRetainedUntil ||
    apiPollRetainedUntil <= now
  ) {
    return null;
  }
  const retainedLimit = tierLimit(apiPollRetainedTier);
  const remainingLimit = Math.max(
    tierLimit(getCurrentApiPollTier({ subscription, prices })),
    quotaOverride ?? 0,
  );
  return retainedLimit > remainingLimit ? retainedLimit : null;
}

function hasCurrency(price: ProPrice, currency: string) {
  return price.amounts[currency] !== undefined;
}

/**
 * The Stripe update for one billing change. Never combines an add-on removal
 * with anything else: `pending_if_incomplete` updates reject `deleted` items.
 */
export function buildSubscriptionUpdate({
  subscription,
  change,
  prices,
  now,
}: {
  subscription: ChangeableSubscription;
  change: BillingChange;
  prices: BillingChangePrices;
  now: Date;
}): Stripe.SubscriptionUpdateParams | BillingChangeError {
  switch (change.type) {
    case "seats": {
      if (change.seatDelta === 0) {
        return { error: "no_change" };
      }
      const quantity = subscription.quantity + change.seatDelta;
      if (quantity < 1) {
        throw new Error("A subscription needs at least one seat");
      }
      return {
        items: [{ id: subscription.subscriptionItemId, quantity }],
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
      };
    }
    case "interval": {
      if (subscription.interval === "year") {
        return { error: "no_change" };
      }
      const seatPrice = resolvePriceSet({
        earlySupporter: isEarlySupporter({
          priceId: subscription.priceId,
          pricing: prices.pro,
        }),
        pricing: prices.pro,
      }).yearly;
      let addonPrice: ProPrice | null = null;
      if (subscription.apiAddonItemId) {
        const addonPrices = requireApiPollAddonPrices(prices);
        const tier = findApiPollTier({
          tier: subscription.apiAddonTier,
          priceId: subscription.apiAddonPriceId,
          prices: addonPrices,
        });
        if (!tier) {
          throw new Error(
            `API add-on price ${subscription.apiAddonPriceId} matches no tier`,
          );
        }
        addonPrice = addonPrices[tier].yearly;
      }
      if (
        !hasCurrency(seatPrice, subscription.currency) ||
        (addonPrice && !hasCurrency(addonPrice, subscription.currency))
      ) {
        return { error: "currency_unsupported" };
      }
      const items: Stripe.SubscriptionUpdateParams.Item[] = [
        {
          id: subscription.subscriptionItemId,
          price: seatPrice.id,
          quantity: subscription.quantity,
        },
      ];
      if (subscription.apiAddonItemId && addonPrice) {
        items.push({ id: subscription.apiAddonItemId, price: addonPrice.id });
      }
      return {
        items,
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
      };
    }
    case "api_tier": {
      const addonPrices = requireApiPollAddonPrices(prices);
      const currentTier = getCurrentApiPollTier({
        subscription,
        prices: addonPrices,
      });
      const kind = classifyApiPollTierChange({
        currentTier,
        retainedTier: subscription.apiPollRetainedTier,
        retainedUntil: getPaidRetainedUntil(subscription),
        targetTier: change.tier,
        now,
      });
      if (kind === "none") {
        return { error: "no_change" };
      }
      if (change.tier === null) {
        if (!subscription.apiAddonItemId) {
          return { error: "no_change" };
        }
        return {
          items: [{ id: subscription.apiAddonItemId, deleted: true }],
          proration_behavior: "none",
        };
      }
      const price =
        addonPrices[change.tier][
          subscription.interval === "year" ? "yearly" : "monthly"
        ];
      if (!hasCurrency(price, subscription.currency)) {
        return { error: "currency_unsupported" };
      }
      const item = subscription.apiAddonItemId
        ? { id: subscription.apiAddonItemId, price: price.id }
        : { price: price.id };
      if (kind === "upgrade") {
        return {
          items: [item],
          proration_behavior: "always_invoice",
          payment_behavior: "pending_if_incomplete",
        };
      }
      return { items: [item], proration_behavior: "none" };
    }
  }
}
