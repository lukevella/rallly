import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscription: vi.fn(),
  addonPrices: vi.fn(),
  portal: vi.fn(),
  preview: vi.fn(),
  refresh: vi.fn(),
}));

// The real client imports @/env, which vitest does not configure. This one
// runs the action body as the signed in owner.
vi.mock("@/lib/safe-action/server", () => {
  const client = {
    metadata: () => client,
    inputSchema: () => client,
    action:
      (body: (args: object) => unknown) =>
      (parsedInput: unknown): unknown =>
        body({ ctx: { user: { id: "u1", customerId: "cus_1" } }, parsedInput }),
  };
  return { authActionClient: client };
});
vi.mock("@/lib/feature-flags/server", () => ({ isFeatureEnabled: () => true }));
vi.mock("@/lib/posthog", () => ({ track: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/effect/run", async () => {
  const { Effect } = await import("effect");
  return { runEffect: Effect.runPromise };
});
vi.mock("@/features/billing/service", async () => {
  const { Layer } = await import("effect");
  return { StripeClient: { layer: Layer.empty }, getStripe: vi.fn() };
});
vi.mock("@/features/billing/constants", () => ({
  isBillingEnabled: true,
  CANCELLATION_COMMENT_MAX_LENGTH: 500,
}));
vi.mock("@/features/billing/nonprofit/data", () => ({}));
vi.mock("@/features/billing/nonprofit/mutations", () => ({}));
vi.mock("@/features/space/data", () => ({
  getActiveSpaceForUser: async () => ({
    id: "s1",
    ownerId: "u1",
    role: "admin",
  }),
  getSpaceSeatCount: async () => 1,
}));
vi.mock("@/features/billing/data", () => ({
  getSpaceSubscription: mocks.subscription,
  getProPrices: async () => ({
    monthly: { id: "pro_m" },
    yearly: { id: "pro_y" },
  }),
  getApiPollAddonPrices: mocks.addonPrices,
  getApiPollQuotaOverride: async () => null,
}));
vi.mock("@/features/billing/mutations", () => ({
  createStripeSubscriptionUpdateConfirmation: mocks.portal,
  previewBillingChange: mocks.preview,
}));

import { Effect } from "effect";
import {
  previewBillingChangeAction,
  switchToYearlyAction,
  updateSeatsAction,
} from "./actions";
import { getBillingRevision } from "./utils";

const subscription = {
  id: "sub_1",
  active: true,
  status: "active" as const,
  cancelAtPeriodEnd: false,
  currency: "usd",
  interval: "month" as const,
  quantity: 2,
  priceId: "pro_m",
  subscriptionItemId: "si_seat",
  discountPercentOff: null,
  discountAmountOff: null,
  periodEnd: new Date("2027-01-15T00:00:00Z"),
  apiAddonItemId: null as string | null,
  apiAddonPriceId: null,
  apiAddonTier: null,
  apiPollRetainedTier: null,
  apiPollRetainedUntil: null,
};
const withAddon = { ...subscription, apiAddonItemId: "si_api" };

const portalActions = [
  ["seats", () => updateSeatsAction({ seatDelta: 1 })],
  ["interval", () => switchToYearlyAction()],
] as const;

describe("seat and interval changes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.portal.mockReturnValue(Effect.succeed("https://portal.test"));
    mocks.preview.mockReturnValue(
      Effect.succeed({ amountDue: 100, currency: "usd" }),
    );
  });

  it.each(
    portalActions,
  )("%s opens the portal without the add-on", async (_, run) => {
    mocks.subscription.mockResolvedValue(subscription);

    await expect(run()).rejects.toThrow("redirect:https://portal.test");
    expect(mocks.addonPrices).not.toHaveBeenCalled();
  });

  it.each(
    portalActions,
  )("%s refuses the portal with the add-on", async (_, run) => {
    mocks.subscription.mockResolvedValue(withAddon);

    await expect(run()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it("previews in the app only with the add-on", async () => {
    const change = { type: "seats" as const, seatDelta: 1 };

    mocks.subscription.mockResolvedValue(subscription);
    await expect(
      previewBillingChangeAction({
        revision: getBillingRevision(subscription),
        change,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    mocks.subscription.mockResolvedValue(withAddon);
    expect(
      await previewBillingChangeAction({
        revision: getBillingRevision(withAddon),
        change,
      }),
    ).toMatchObject({ ok: true, amountDue: 100 });
  });

  it("refuses to preview a change from a page that is out of date", async () => {
    mocks.subscription.mockResolvedValue({ ...withAddon, quantity: 5 });

    expect(
      await previewBillingChangeAction({
        revision: getBillingRevision(withAddon),
        change: { type: "seats", seatDelta: 1 },
      }),
    ).toEqual({ ok: false, reason: "conflict" });
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
  });
});
