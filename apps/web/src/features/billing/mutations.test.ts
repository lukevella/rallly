import { Cause, Effect, Exit, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

vi.mock("@rallly/database", () => ({ prisma: {} }));
vi.mock("@/features/billing/constants", () => ({ isBillingEnabled: true }));

import type { ApiPollTier } from "@rallly/billing/pricing";
import { Database } from "@/lib/effect/db";
import {
  applyBillingChange,
  createAccountPortalSession,
  deleteStripeCustomer,
  previewBillingChange,
} from "./mutations";
import type { BillingChange } from "./schema";
import { StripeClient, StripeRequestError } from "./service";

function stripeFailing(cause: unknown) {
  return Layer.succeed(
    StripeClient,
    StripeClient.of({
      request: () => Effect.fail(new StripeRequestError({ cause })),
    }),
  );
}

describe("deleteStripeCustomer", () => {
  it("treats a customer Stripe no longer has as deleted", async () => {
    const exit = await Effect.runPromiseExit(
      deleteStripeCustomer({ customerId: "cus_gone" }).pipe(
        Effect.provide(stripeFailing({ code: "resource_missing" })),
      ),
    );

    expect(Exit.isSuccess(exit)).toBe(true);
  });

  it("dies with any other Stripe error as it was thrown", async () => {
    const stripeError = Object.assign(new Error("rate limited"), {
      code: "rate_limit",
    });
    const exit = await Effect.runPromiseExit(
      deleteStripeCustomer({ customerId: "cus_1" }).pipe(
        Effect.provide(stripeFailing(stripeError)),
      ),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(stripeError);
  });
});

describe("createAccountPortalSession", () => {
  function fakeStripe() {
    const stripeDown = new Error("stripe down");
    let failNextCreate = true;
    const createConfiguration = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (failNextCreate) {
        failNextCreate = false;
        throw stripeDown;
      }
      return { id: "bpc_account" };
    });
    const client = {
      billingPortal: {
        configurations: {
          // Stripe has no matching configuration yet.
          list: vi.fn(async function* () {}),
          create: createConfiguration,
        },
        sessions: {
          create: vi.fn(async () => ({ url: "https://portal.test" })),
        },
      },
    };
    const layer = Layer.succeed(
      StripeClient,
      StripeClient.of({
        request: (call) =>
          Effect.tryPromise({
            // biome-ignore lint/suspicious/noExplicitAny: partial fake client
            try: () => Promise.resolve(call(client as any)),
            catch: (cause) => new StripeRequestError({ cause }),
          }),
      }),
    );
    return { client, createConfiguration, layer, stripeDown };
  }

  // One test, because the configuration id is memoised per process.
  it("shares one in-flight configuration create and retries after a failure", async () => {
    const { createConfiguration, layer, stripeDown } = fakeStripe();
    const open = (customerId: string) =>
      createAccountPortalSession({ customerId });
    const openTwice = Effect.all([open("cus_1"), open("cus_2")], {
      concurrency: "unbounded",
    }).pipe(Effect.provide(layer));

    // Both callers wait on the same failed create, and both receive its
    // error. Each exit is collected separately so the first failure does not
    // interrupt the second caller; the timeout fails the test if the waiting
    // caller is never told.
    const [first, second] = await Effect.runPromise(
      Effect.all([Effect.exit(open("cus_1")), Effect.exit(open("cus_2"))], {
        concurrency: "unbounded",
      }).pipe(Effect.timeout("1 second"), Effect.provide(layer)),
    );
    for (const exit of [first, second]) {
      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(stripeDown);
    }
    expect(createConfiguration).toHaveBeenCalledTimes(1);

    // The failure was not remembered: the next pair creates once more and
    // both get a session.
    const urls = await Effect.runPromise(openTwice);
    expect(urls).toEqual(["https://portal.test", "https://portal.test"]);
    expect(createConfiguration).toHaveBeenCalledTimes(2);

    // Resolved ids are remembered.
    await Effect.runPromise(openTwice);
    expect(createConfiguration).toHaveBeenCalledTimes(2);
  });
});

describe("billing changes", () => {
  const DAY = 86_400_000;
  const periodEnd = new Date(Math.floor(Date.now() / 1000) * 1000 + 20 * DAY);

  const price = (id: string, amount: number) => ({
    id,
    amount,
    currency: "usd",
    amounts: { usd: amount },
  });
  const tier = (name: string, monthly: number) => ({
    monthly: price(`${name}_m`, monthly),
    yearly: price(`${name}_y`, monthly * 10),
  });
  const prices = {
    pro: {
      monthly: price("pro_m", 1000),
      yearly: price("pro_y", 7200),
      earlySupporter: undefined,
    },
    apiPollAddon: {
      small: tier("small", 3000),
      medium: tier("medium", 5000),
      large: tier("large", 9000),
      xlarge: tier("xlarge", 20000),
    },
  };

  const subscription = {
    id: "sub_1",
    currency: "usd",
    interval: "month" as const,
    quantity: 2,
    priceId: "pro_m",
    subscriptionItemId: "si_seat",
    apiAddonItemId: null as string | null,
    apiAddonPriceId: null as string | null,
    apiAddonTier: null as ApiPollTier | null,
    apiPollRetainedTier: null as ApiPollTier | null,
    apiPollRetainedUntil: null as Date | null,
    periodEnd,
  };
  const withAddon = (name: ApiPollTier) => ({
    ...subscription,
    apiAddonItemId: "si_api",
    apiAddonPriceId: `${name}_m`,
    apiAddonTier: name,
  });

  type Item = {
    id?: string;
    price?: string;
    quantity?: number;
    deleted?: boolean;
  };

  /**
   * Stripe as it behaved in test mode: a declined `pending_if_incomplete`
   * update leaves the items alone, and a later update voids its invoice.
   */
  function setup({
    start = subscription,
    card = "ok",
    claimed = false,
    overlaps = 0,
    fetchedStatus = "active",
  }: {
    start?: typeof subscription;
    card?: "ok" | "declined" | "refused" | "timeout" | "answer_lost";
    claimed?: boolean;
    /** How often a webhook has saved the row since the request started. */
    overlaps?: number;
    /** Stripe's status when the subscription is fetched again. */
    fetchedStatus?: string;
  } = {}) {
    const log: string[] = [];
    let items = [
      { id: "si_seat", price: "pro_m", quantity: start.quantity },
      ...(start.apiAddonItemId
        ? [
            {
              id: start.apiAddonItemId,
              price: start.apiAddonPriceId as string,
              quantity: 1,
            },
          ]
        : []),
    ];
    const toPrice = (id: string) => {
      const [name, interval] = id.split("_");
      return {
        id,
        unit_amount: 1,
        recurring: { interval: interval === "y" ? "year" : "month" },
        metadata:
          name === "pro" ? {} : { addon: "api", api_poll_tier: name as string },
      };
    };
    const snapshot = (status: string) => ({
      id: "sub_1",
      status,
      currency: "usd",
      current_period_start: Math.floor(Date.now() / 1000),
      current_period_end: periodEnd.getTime() / 1000,
      cancel_at_period_end: false,
      items: {
        data: items.map((item) => ({ ...item, price: toPrice(item.price) })),
      },
    });
    const retrieve = vi.fn(async () => snapshot(fetchedStatus));
    const update = vi.fn(
      async (
        _id: string,
        params: {
          items: Item[];
          payment_behavior?: string;
          proration_behavior?: string;
        },
      ) => {
        log.push(
          `stripe:${params.items.map((item) => (item.deleted ? "delete" : (item.price ?? `x${item.quantity}`))).join("+")}:${params.proration_behavior}`,
        );
        const charges = params.payment_behavior === "pending_if_incomplete";
        if (charges && card === "refused") {
          throw Object.assign(new Error("refused"), { statusCode: 400 });
        }
        if (charges && card === "timeout") {
          throw new Error("timeout");
        }
        const pending = charges && card === "declined";
        if (!pending) {
          for (const { id, deleted, ...change } of params.items) {
            if (deleted) {
              items = items.filter((item) => item.id !== id);
            } else if (id) {
              items = items.map((item) =>
                item.id === id ? { ...item, ...change } : item,
              );
            } else {
              items = [
                ...items,
                { id: "si_new", price: change.price as string, quantity: 1 },
              ];
            }
          }
        }
        return {
          id: "sub_1",
          status: "active",
          currency: "usd",
          current_period_start: Math.floor(Date.now() / 1000),
          current_period_end: periodEnd.getTime() / 1000,
          cancel_at_period_end: false,
          items: {
            data: items.map((item) => ({
              ...item,
              price: toPrice(item.price),
            })),
          },
          pending_update: pending ? {} : null,
          latest_invoice: { hosted_invoice_url: "https://pay.test" },
        };
      },
    );
    const amounts: Record<string, number> = { medium_m: 2000, large_m: 6000 };
    const retrieveUpcoming = vi.fn(
      async (params: { subscription_items: Item[] }) => {
        const total = amounts[params.subscription_items[0]?.price ?? ""] ?? 700;
        return {
          total,
          amount_due: Math.max(0, total - 500),
          starting_balance: -500,
          currency: "usd",
        };
      },
    );
    const rows: Record<string, unknown>[] = [];
    const locks: unknown[] = [];
    const wheres: Record<string, unknown>[] = [];
    let remainingOverlaps = overlaps;
    const write = async ({
      where,
      data,
    }: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => {
      if ("changeLockedUntil" in data) {
        locks.push(data.changeLockedUntil);
        return { count: claimed ? 0 : 1 };
      }
      if ("syncedAt" in data && remainingOverlaps > 0) {
        remainingOverlaps--;
        return { count: 0 };
      }
      wheres.push(where);
      log.push("db");
      rows.push(data);
      return { count: 1 };
    };
    const client = {
      $queryRaw: async () => [{ id: "space_1" }],
      subscription: { update: write, updateMany: write },
    } as unknown as (typeof Database.Service)["client"];
    const layer = Layer.merge(
      Layer.succeed(
        Database,
        Database.of({
          client,
          runTransaction: (fn) => fn(client),
          runBatch: () => Promise.reject(new Error("not used")),
        }),
      ),
      Layer.succeed(
        StripeClient,
        StripeClient.of({
          request: (call) =>
            Effect.tryPromise({
              try: () =>
                Promise.resolve(
                  call({
                    subscriptions: { update, retrieve },
                    invoices: { retrieveUpcoming },
                    // biome-ignore lint/suspicious/noExplicitAny: partial fake client
                  } as any),
                ),
              catch: (cause) => new StripeRequestError({ cause }),
            }),
        }),
      ),
    );
    return {
      log,
      rows,
      wheres,
      locks,
      retrieve,
      retrieveUpcoming,
      addon: () => items.find((item) => item.id !== "si_seat")?.price ?? null,
      apply: (change: BillingChange) =>
        Effect.runPromise(
          applyBillingChange({
            spaceId: "space_1",
            subscription: start,
            change,
            prices,
          }).pipe(Effect.provide(layer)),
        ),
      preview: (change: BillingChange) =>
        Effect.runPromise(
          previewBillingChange({ subscription: start, change, prices }).pipe(
            Effect.provide(layer),
          ),
        ),
    };
  }

  const toTier = (name: ApiPollTier | null): BillingChange => ({
    type: "api_tier",
    tier: name,
  });

  // Paid for medium this period, then moved down to small
  const afterDowngrade = {
    ...withAddon("small"),
    apiPollRetainedTier: "medium" as const,
    apiPollRetainedUntil: periodEnd,
  };

  it("writes the new tier to the row as soon as a purchase is paid", async () => {
    const { apply, rows } = setup();

    expect(await apply(toTier("small"))).toEqual({ ok: true });
    expect(rows).toEqual([
      expect.objectContaining({
        apiAddonTier: "small",
        apiAddonItemId: "si_new",
        subscriptionItemId: "si_seat",
        quantity: 2,
        syncedAt: expect.any(Date),
      }),
    ]);
  });

  it("returns the invoice link and writes nothing when the card declines", async () => {
    const { apply, rows, addon } = setup({
      start: withAddon("small"),
      card: "declined",
    });

    expect(await apply(toTier("large"))).toEqual({
      ok: false,
      reason: "payment_failed",
      paymentUrl: "https://pay.test",
    });
    expect(rows).toEqual([]);
    expect(addon()).toBe("small_m");
  });

  it.each([
    { target: "small" as const, step: "stripe:small_m:none" },
    { target: null, step: "stripe:delete:none" },
  ])("retains the paid tier before Stripe hears of a move to $target", async ({
    target,
    step,
  }) => {
    const { apply, rows, log } = setup({ start: withAddon("large") });

    expect(await apply(toTier(target))).toEqual({ ok: true });
    expect(log).toEqual(["db", step, "db"]);
    expect(rows[0]).toEqual({
      apiPollRetainedTier: "large",
      apiPollRetainedUntil: periodEnd,
    });
    expect(rows[1]).toMatchObject({ apiAddonTier: target });
  });

  it("keeps the highest tier paid for across two downgrades", async () => {
    const { apply, rows } = setup({ start: afterDowngrade });

    await apply(toTier(null));
    expect(rows[0]).toMatchObject({ apiPollRetainedTier: "medium" });
  });

  it("forgets a retained tier from a period that has ended", async () => {
    const { apply, rows, log } = setup({
      start: {
        ...afterDowngrade,
        apiPollRetainedUntil: new Date(periodEnd.getTime() - 30 * DAY),
      },
    });

    await apply(toTier(null));
    expect(rows[0]).toMatchObject({ apiPollRetainedTier: "small" });
    expect(log[1]).toBe("stripe:delete:none");
  });

  it("upgrades from the retained tier so its price is not charged twice", async () => {
    const { apply, log, addon } = setup({ start: afterDowngrade });

    expect(await apply(toTier("large"))).toEqual({ ok: true });
    expect(log).toEqual([
      "stripe:medium_m:none",
      "stripe:large_m:always_invoice",
      "db",
    ]);
    expect(addon()).toBe("large_m");
  });

  it.each([
    "declined",
    "refused",
  ] as const)("moves back to the lower price when an upgrade from a retained tier is %s", async (card) => {
    const { apply, rows, addon } = setup({ start: afterDowngrade, card });

    const result = apply(toTier("large"));
    if (card === "declined") {
      // Moving back voids the invoice, so there is no link to offer
      expect(await result).toEqual({
        ok: false,
        reason: "payment_failed",
        paymentUrl: null,
      });
    } else {
      await expect(result).rejects.toThrow("refused");
    }
    expect(addon()).toBe("small_m");
    expect(rows).toEqual([]);
  });

  it("removes the add-on again when re-adding it above a retained tier is declined", async () => {
    const { apply, addon } = setup({
      start: {
        ...subscription,
        apiPollRetainedTier: "medium",
        apiPollRetainedUntil: periodEnd,
      },
      card: "declined",
    });

    expect(await apply(toTier("large"))).toMatchObject({ ok: false });
    expect(addon()).toBeNull();
  });

  it("moves back when the upgrade timed out and Stripe never made it", async () => {
    const { apply, addon, rows, locks } = setup({
      start: afterDowngrade,
      card: "timeout",
    });

    await expect(apply(toTier("large"))).rejects.toThrow("timeout");
    expect(addon()).toBe("small_m");
    expect(rows).toEqual([]);
    expect(locks).toEqual([expect.any(Date), null]);
  });

  it("keeps a paid upgrade whose answer was lost", async () => {
    const { apply, addon, rows } = setup({
      start: afterDowngrade,
      card: "answer_lost",
    });

    expect(await apply(toTier("large"))).toEqual({ ok: true });
    expect(addon()).toBe("large_m");
    expect(rows).toEqual([expect.objectContaining({ apiAddonTier: "large" })]);
  });

  it("refuses to start when the subscription changed or is being changed", async () => {
    const { apply, log, rows } = setup({
      start: withAddon("medium"),
      claimed: true,
    });

    await expect(apply(toTier("small"))).rejects.toMatchObject({
      _tag: "BillingChangeRejected",
      reason: "conflict",
    });
    expect(log).toEqual([]);
    expect(rows).toEqual([]);
  });

  it("fetches again when a webhook saved the row meanwhile, so a cancellation stays", async () => {
    const { apply, rows, retrieve } = setup({
      overlaps: 1,
      fetchedStatus: "canceled",
    });

    await apply(toTier("small"));
    expect(retrieve).toHaveBeenCalledTimes(1);
    expect(rows).toEqual([
      expect.objectContaining({ status: "canceled", active: false }),
    ]);
  });

  it("leaves the row to the webhooks when they keep overlapping", async () => {
    const { apply, rows, retrieve } = setup({ overlaps: 10 });

    expect(await apply(toTier("small"))).toEqual({ ok: true });
    expect(retrieve).toHaveBeenCalledTimes(3);
    expect(rows).toEqual([]);
  });

  it("clears only what the monthly period retained on a switch to yearly", async () => {
    const { apply, rows, wheres } = setup({ start: afterDowngrade });

    expect(await apply({ type: "interval" })).toEqual({ ok: true });
    expect(rows).toEqual([
      { apiPollRetainedTier: null, apiPollRetainedUntil: null },
      expect.objectContaining({ interval: "year", apiAddonTier: "small" }),
    ]);
    expect(wheres[0]).toMatchObject({
      apiPollRetainedUntil: { lte: periodEnd },
    });
  });

  it("leaves the retained tier alone on a seat change", async () => {
    const { apply, rows } = setup({ start: afterDowngrade });

    await apply({ type: "seats", seatDelta: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 3 });
    expect(rows[0]).not.toHaveProperty("apiPollRetainedTier");
  });

  it("previews what Stripe would charge now", async () => {
    const { preview } = setup();

    expect(await preview(toTier("large"))).toEqual({
      amountDue: 5500,
      currency: "usd",
    });
  });

  it("previews no charge for a downgrade without asking Stripe", async () => {
    const { preview, retrieveUpcoming } = setup({ start: withAddon("large") });

    expect(await preview(toTier(null))).toEqual({
      amountDue: 0,
      currency: "usd",
    });
    expect(retrieveUpcoming).not.toHaveBeenCalled();
  });

  it("takes the retained tier off the preview and uses the balance once", async () => {
    const { preview } = setup({ start: afterDowngrade });

    expect(await preview(toTier("large"))).toEqual({
      amountDue: 6000 - 2000 - 500,
      currency: "usd",
    });
  });

  it("rejects a change that does nothing before calling Stripe", async () => {
    const { apply, log } = setup({ start: withAddon("small") });

    await expect(apply(toTier("small"))).rejects.toMatchObject({
      _tag: "BillingChangeRejected",
      reason: "no_change",
    });
    expect(log).toEqual([]);
  });
});
