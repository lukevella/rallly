import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockIsFeatureEnabled = vi.fn();
const mockGetApiPollQuota = vi.fn();
const mockGetSpaceSubscription = vi.fn();
const mockGetApiPollAddonPrices = vi.fn();

vi.mock("@/lib/feature-flags/server", () => ({
  isFeatureEnabled: (feature: string) => mockIsFeatureEnabled(feature),
}));

vi.mock("@/features/space/loaders", () => ({
  loadActiveSpace: () => Promise.resolve({ id: "space-1" }),
}));

vi.mock("@/features/api-keys/quota/data", () => ({
  getApiPollQuota: (args: unknown) => mockGetApiPollQuota(args),
}));

vi.mock("@/features/billing/data", () => ({
  getSpaceSubscription: (spaceId: string) => mockGetSpaceSubscription(spaceId),
  getApiPollAddonPrices: () => mockGetApiPollAddonPrices(),
}));

import { loadApiPollQuota } from "./loaders";

const periodEnd = new Date("2100-01-20T00:00:00Z");

const subscription = {
  id: "sub_1",
  active: true,
  status: "active",
  cancelAtPeriodEnd: false,
  currency: "usd",
  interval: "month",
  quantity: 1,
  priceId: "price_pro",
  subscriptionItemId: "si_pro",
  discountPercentOff: null,
  discountAmountOff: null,
  periodEnd,
  apiAddonItemId: "si_api",
  apiAddonPriceId: "price_api",
  apiAddonTier: "medium",
  apiPollRetainedTier: null,
  apiPollRetainedUntil: null,
};

const tierPrices = (monthly: number) => ({
  monthly: { id: `m_${monthly}`, amounts: { usd: monthly } },
  yearly: { id: `y_${monthly}`, amounts: { usd: monthly * 10 } },
});

const addonPrices = {
  small: tierPrices(3000),
  medium: tierPrices(5000),
  large: tierPrices(9000),
  xlarge: tierPrices(20000),
};

describe("loadApiPollQuota", () => {
  const quota = { limit: 500, used: 12 };

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsFeatureEnabled.mockReturnValue(true);
    mockGetApiPollQuota.mockResolvedValue(quota);
    mockGetSpaceSubscription.mockResolvedValue(subscription);
    mockGetApiPollAddonPrices.mockResolvedValue(addonPrices);
  });

  it("returns null without reading anything when the switch is off", async () => {
    mockIsFeatureEnabled.mockReturnValue(false);

    await expect(loadApiPollQuota()).resolves.toBeNull();
    expect(mockIsFeatureEnabled).toHaveBeenCalledWith("apiPollQuota");
    expect(mockGetApiPollQuota).not.toHaveBeenCalled();
    expect(mockGetApiPollAddonPrices).not.toHaveBeenCalled();
  });

  it("returns the quota with the tiers the subscription can change to", async () => {
    await expect(loadApiPollQuota()).resolves.toMatchObject({
      ...quota,
      currentTier: "medium",
      prices: {
        currency: "usd",
        interval: "month",
        amounts: { small: 3000, medium: 5000, large: 9000, xlarge: 20000 },
      },
      canChange: true,
      unavailableReason: null,
      keptOnDowngrade: { limit: 500, until: periodEnd },
    });
    expect(mockGetApiPollQuota).toHaveBeenCalledWith({
      spaceId: "space-1",
      now: expect.any(Date),
    });
  });

  it("prices the tiers for a yearly subscription", async () => {
    mockGetSpaceSubscription.mockResolvedValue({
      ...subscription,
      interval: "year",
    });

    await expect(loadApiPollQuota()).resolves.toMatchObject({
      prices: { interval: "year", amounts: { small: 30000 } },
    });
  });

  it("has no amount for a currency the add-on is not sold in", async () => {
    mockGetSpaceSubscription.mockResolvedValue({
      ...subscription,
      currency: "sek",
    });

    await expect(loadApiPollQuota()).resolves.toMatchObject({
      prices: { currency: "sek", amounts: { small: null } },
    });
  });

  it("keeps the higher of an earlier retained tier on a downgrade", async () => {
    mockGetSpaceSubscription.mockResolvedValue({
      ...subscription,
      apiPollRetainedTier: "large",
      apiPollRetainedUntil: periodEnd,
    });

    await expect(loadApiPollQuota()).resolves.toMatchObject({
      keptOnDowngrade: { limit: 1000, until: periodEnd },
    });
  });

  it("still returns the quota when the prices cannot be read", async () => {
    mockGetApiPollAddonPrices.mockRejectedValue(new Error("Stripe is down"));

    await expect(loadApiPollQuota()).resolves.toMatchObject({
      ...quota,
      currentTier: "medium",
      prices: null,
      canChange: false,
      unavailableReason: "prices_unavailable",
    });
  });

  it.each([
    ["no_subscription", null],
    ["payment_due", { ...subscription, status: "past_due" }],
    ["cancelling", { ...subscription, cancelAtPeriodEnd: true }],
  ])("cannot change tier when %s", async (unavailableReason, stored) => {
    mockGetSpaceSubscription.mockResolvedValue(stored);

    await expect(loadApiPollQuota()).resolves.toMatchObject({
      canChange: false,
      unavailableReason,
    });
  });
});
