import "server-only";

import type { ApiPollTier } from "@rallly/billing/pricing";
import { API_POLL_TIERS, apiPollTierLimits } from "@rallly/billing/pricing";
import { createLogger } from "@rallly/logger";
import { cache } from "react";
import { getApiPollQuota } from "@/features/api-keys/quota/data";
import {
  getApiPollAddonPrices,
  getSpaceSubscription,
} from "@/features/billing/data";
import {
  getApiPollTierUnavailableReason,
  getBillingRevision,
  getCurrentApiPollTier,
  getRetainedApiPollTier,
} from "@/features/billing/utils";
import { loadActiveSpace } from "@/features/space/loaders";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

const logger = createLogger("api-poll-quota");

/** A failure only disables the tier picker, so the usage still shows. */
async function loadOptionalAddonPrices() {
  try {
    return await getApiPollAddonPrices();
  } catch (error) {
    logger.error({ err: error }, "Failed to load the API add-on prices");
    return null;
  }
}

/**
 * The active space's API poll quota for the current month, and what its
 * subscription can change it to. Null when API polls are not limited, so
 * there is no usage to show and nothing to buy.
 */
export const loadApiPollQuota = cache(async () => {
  // Before the prices are read: that throws until they exist in Stripe
  if (!isFeatureEnabled("apiPollQuota")) {
    return null;
  }

  const space = await loadActiveSpace();
  const now = new Date();
  const [quota, subscription, addonPrices] = await Promise.all([
    getApiPollQuota({ spaceId: space.id, now }),
    getSpaceSubscription(space.id),
    loadOptionalAddonPrices(),
  ]);

  const unavailableReason =
    getApiPollTierUnavailableReason(subscription) ??
    (addonPrices ? null : ("prices_unavailable" as const));

  // What a downgrade keeps does not depend on the tier it goes to
  const kept = subscription
    ? getRetainedApiPollTier({
        subscription,
        change: { type: "api_tier", tier: null },
        prices: addonPrices,
        now,
      })
    : null;

  return {
    ...quota,
    currentTier: subscription
      ? getCurrentApiPollTier({ subscription, prices: addonPrices })
      : null,
    /** Null amounts are tiers with no price in the subscription's currency. */
    prices:
      subscription && addonPrices
        ? {
            currency: subscription.currency,
            interval: subscription.interval,
            amounts: Object.fromEntries(
              API_POLL_TIERS.map((tier) => [
                tier,
                addonPrices[tier][
                  subscription.interval === "year" ? "yearly" : "monthly"
                ].amounts[subscription.currency] ?? null,
              ]),
            ) as Record<ApiPollTier, number | null>,
          }
        : null,
    canChange: unavailableReason === null,
    unavailableReason,
    /** The limit a downgrade made now would keep, and until when. */
    keptOnDowngrade: kept?.apiPollRetainedTier
      ? {
          limit: apiPollTierLimits[kept.apiPollRetainedTier],
          until: kept.apiPollRetainedUntil,
        }
      : null,
    revision: subscription ? getBillingRevision(subscription) : null,
  };
});
