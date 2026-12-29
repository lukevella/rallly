import { expect, test } from "@playwright/test";
import type { Stripe } from "@rallly/billing";
import { prisma } from "@rallly/database";
import { Effect, Layer } from "effect";
import { getSpaceSubscription } from "@/features/billing/data";
import { applyBillingChange } from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import { handleStripeWebhookEvent } from "@/features/billing/webhook/mutations";
import { LicenseManager } from "@/features/licensing/service";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

// Exercised directly against the database: the order in which overlapping
// events fetch and commit cannot be controlled through the route.

const EMAIL = "stripe-webhook-races@example.com";
let userId: string;
let spaceId: string;

test.beforeEach(async () => {
  await prisma.user.deleteMany({ where: { email: EMAIL } });
  const user = await createUserInDb({ email: EMAIL, name: "Webhook Races" });
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  userId = user.id;
  spaceId = space.id;
});

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: EMAIL } });
});

function stripeSubscription({
  id,
  seats = 1,
  status = "active",
}: {
  id: string;
  seats?: number;
  status?: Stripe.Subscription.Status;
}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    id,
    status,
    currency: "usd",
    created: now,
    start_date: now,
    current_period_start: now,
    current_period_end: now + 30 * 86400,
    cancel_at_period_end: false,
    metadata: { userId, spaceId },
    items: {
      data: [
        {
          id: `si_${id}`,
          quantity: seats,
          price: {
            id: "price_test",
            unit_amount: 700,
            recurring: { interval: "month" },
            metadata: {},
          },
        },
      ],
    },
  } as unknown as Stripe.Subscription;
}

/** Handles one event, with `fetched` as Stripe's answer to the refetch. */
function handle(
  type: "created" | "updated" | "deleted",
  subscriptionId: string,
  fetched: () => Promise<Stripe.Subscription>,
) {
  const stripe = {
    subscriptions: { retrieve: fetched },
    invoices: { list: async () => ({ data: [] }) },
  } as unknown as Stripe;

  return Effect.runPromise(
    handleStripeWebhookEvent({
      id: `evt_${type}_${subscriptionId}`,
      type: `customer.subscription.${type}`,
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: subscriptionId, status: "active" } },
    } as unknown as Stripe.Event).pipe(
      Effect.provide(
        Layer.succeed(
          StripeClient,
          StripeClient.of({
            request: (call) =>
              Effect.promise(() => Promise.resolve(call(stripe))),
          }),
        ),
      ),
      // Subscription events never reach it.
      Effect.provide(LicenseManager.layer),
      Effect.provide(Database.layer(() => prisma)),
    ),
  );
}

/**
 * Starts an event whose first fetch has begun but answers only on `finish`.
 * Any fetch after that one gets `current`.
 */
async function startSlow(
  type: "created" | "updated",
  subscriptionId: string,
  current: Stripe.Subscription,
) {
  const fetching = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Stripe.Subscription>();
  let fetches = 0;
  const handled = handle(type, subscriptionId, async () => {
    fetches++;
    if (fetches > 1) return current;
    fetching.resolve();
    return answer.promise;
  });
  await fetching.promise;
  // Fetch times are kept in milliseconds; the next one must be later.
  await new Promise((resolve) => setTimeout(resolve, 10));
  return {
    finish: (subscription: Stripe.Subscription) => {
      answer.resolve(subscription);
      return handled;
    },
  };
}

async function expectCancelled(id: string) {
  const row = await prisma.subscription.findUniqueOrThrow({
    where: { id },
    include: { space: true },
  });
  expect(row).toMatchObject({ active: false, status: "canceled" });
  expect(row.space.tier).toBe("hobby");
}

function lockWaiters() {
  return prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::int AS waiting FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'
  `.then(([row]) => row.waiting);
}

test("a slow fetch does not overwrite newer subscription data", async () => {
  const id = `sub_seats_${spaceId}`;
  const before = stripeSubscription({ id, seats: 5 });
  const after = stripeSubscription({ id, seats: 10 });
  await handle("created", id, async () => before);

  const slow = await startSlow("updated", id, after);
  await handle("updated", id, async () => after);
  await slow.finish(before);

  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  expect(row.quantity).toBe(10);
});

test("a fetch that started first but read last is not lost", async () => {
  const id = `sub_read_last_${spaceId}`;
  const before = stripeSubscription({ id, seats: 5 });
  const after = stripeSubscription({ id, seats: 10 });

  const slow = await startSlow("updated", id, after);
  await handle("updated", id, async () => before);
  await slow.finish(after);

  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  expect(row.quantity).toBe(10);
});

test("a fetch that started last but read first does not overwrite newer data", async () => {
  const id = `sub_read_first_${spaceId}`;
  const before = stripeSubscription({ id, seats: 5 });
  const after = stripeSubscription({ id, seats: 10 });

  const first = await startSlow("updated", id, after);
  const last = await startSlow("updated", id, after);
  await first.finish(after);
  await last.finish(before);

  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  expect(row.quantity).toBe(10);
});

test("an event that keeps overlapping others fails so Stripe retries it", async () => {
  const id = `sub_contended_${spaceId}`;
  await handle("created", id, async () => stripeSubscription({ id, seats: 5 }));
  await prisma.subscription.update({
    where: { id },
    data: { syncedAt: new Date(Date.now() + 60_000) },
  });

  await expect(
    handle("updated", id, async () => stripeSubscription({ id, seats: 10 })),
  ).rejects.toThrow(/overlapping/);

  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  expect(row.quantity).toBe(5);
});

test("a slow fetch does not reactivate a cancelled subscription", async () => {
  const id = `sub_cancelled_${spaceId}`;
  const active = stripeSubscription({ id });
  const canceled = stripeSubscription({ id, status: "canceled" });
  await handle("created", id, async () => active);

  const slow = await startSlow("updated", id, canceled);
  await handle("deleted", id, async () => canceled);
  await slow.finish(active);

  await expectCancelled(id);
});

test("a cancellation that arrives before the subscription is saved sticks", async () => {
  const id = `sub_cancelled_early_${spaceId}`;
  const canceled = stripeSubscription({ id, status: "canceled" });

  const slow = await startSlow("created", id, canceled);
  await handle("deleted", id, async () => canceled);
  await slow.finish(stripeSubscription({ id }));

  await expectCancelled(id);
});

test("a cancellation is handled when the subscriber's account is gone", async () => {
  const id = `sub_no_user_${spaceId}`;
  const canceled = stripeSubscription({ id, status: "canceled" });
  canceled.metadata.userId = "deleted-user";

  await handle("deleted", id, async () => canceled);

  expect(await prisma.subscription.count({ where: { id } })).toBe(0);
});

test("a space stays pro when one subscription ends as another starts", async () => {
  const oldId = `sub_old_${spaceId}`;
  const newId = `sub_new_${spaceId}`;
  await handle("created", oldId, async () => stripeSubscription({ id: oldId }));
  await prisma.space.update({
    where: { id: spaceId },
    data: { showBranding: true },
  });
  await prisma.spaceMemberInvite.create({
    data: {
      spaceId,
      email: "stripe-webhook-races-invitee@example.com",
      role: "MEMBER",
      inviterId: userId,
    },
  });

  // Holding the space's row keeps both events waiting on it at once, in the
  // order they arrived, so the race happens on every run.
  let events: Promise<unknown>[] = [];
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM spaces WHERE id = ${spaceId} FOR NO KEY UPDATE`;
      events = [
        handle("created", newId, async () => stripeSubscription({ id: newId })),
      ];
      await expect.poll(lockWaiters).toBe(1);
      events.push(
        handle("deleted", oldId, async () =>
          stripeSubscription({ id: oldId, status: "canceled" }),
        ),
      );
      await expect.poll(lockWaiters).toBe(2);
    },
    { timeout: 20_000 },
  );
  await Promise.all(events);

  const space = await prisma.space.findUniqueOrThrow({
    where: { id: spaceId },
    include: { memberInvites: true, subscriptions: true },
  });
  expect(space.subscriptions.filter((row) => row.active)).toHaveLength(1);
  expect(space).toMatchObject({ tier: "pro", showBranding: true });
  expect(space.memberInvites).toHaveLength(1);
});

test.describe("changes made in the app", () => {
  const price = (id: string) => ({
    id,
    amount: 1,
    currency: "usd",
    amounts: { usd: 1 },
  });
  const pair = (id: string) => ({
    monthly: price(`${id}_m`),
    yearly: price(`${id}_y`),
  });
  const prices = {
    pro: { ...pair("pro"), earlySupporter: undefined },
    apiPollAddon: {
      small: pair("small"),
      medium: pair("medium"),
      large: pair("large"),
      xlarge: pair("xlarge"),
    },
  };

  async function readSubscription() {
    const subscription = await getSpaceSubscription(spaceId);
    if (!subscription) throw new Error("No subscription");
    return subscription;
  }

  function addSeat({
    subscription,
    answer,
    current,
  }: {
    subscription: Awaited<ReturnType<typeof readSubscription>>;
    answer: () => Promise<Stripe.Subscription>;
    current?: Stripe.Subscription;
  }) {
    // Stripe has what the row says until the change is made
    let latest: Stripe.Subscription | undefined = {
      ...stripeSubscription({
        id: subscription.id,
        seats: subscription.quantity,
      }),
      current_period_end: subscription.periodEnd.getTime() / 1000,
    };
    const stripe = {
      subscriptions: {
        update: () => {
          latest = current;
          return answer();
        },
        retrieve: async () => latest,
      },
    } as unknown as Stripe;
    return Effect.runPromise(
      applyBillingChange({
        spaceId,
        subscription,
        change: { type: "seats", seatDelta: 1 },
        prices,
        prorationDate: Math.floor(Date.now() / 1000),
        priceIds: [],
      }).pipe(
        Effect.catchTag("BillingChangeRejected", ({ reason }) =>
          Effect.succeed({ ok: false as const, reason }),
        ),
        Effect.catchTag("BillingPreviewExpired", (error) => Effect.die(error)),
        Effect.provide(
          Layer.succeed(
            StripeClient,
            StripeClient.of({
              request: (call) =>
                Effect.promise(() => Promise.resolve(call(stripe))),
            }),
          ),
        ),
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
  }

  test("only one of two changes made at once reaches Stripe", async () => {
    const id = "sub_app_race";
    await handle("created", id, async () => stripeSubscription({ id }));
    const subscription = await readSubscription();
    const updating = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<Stripe.Subscription>();
    let updates = 0;
    const first = addSeat({
      subscription,
      answer: () => {
        updates++;
        updating.resolve();
        return answer.promise;
      },
    });
    await updating.promise;
    const second = async () => {
      updates++;
      return stripeSubscription({ id, seats: 2 });
    };

    // While the first is still in Stripe
    expect(await addSeat({ subscription, answer: second })).toEqual({
      ok: false,
      reason: "conflict",
    });
    answer.resolve(stripeSubscription({ id, seats: 2 }));
    expect(await first).toEqual({ ok: true });

    // After it, from the state the first replaced
    expect(await addSeat({ subscription, answer: second })).toEqual({
      ok: false,
      reason: "conflict",
    });
    expect(updates).toBe(1);

    // From the state it left, the next change can start
    const next = await readSubscription();
    expect(next.quantity).toBe(2);
    const { changeLockedUntil } = await prisma.subscription.findUniqueOrThrow({
      where: { id },
    });
    expect(changeLockedUntil).toBeNull();
  });

  test("a slow answer does not reactivate a cancelled subscription", async () => {
    const id = "sub_app_cancelled";
    await handle("created", id, async () => stripeSubscription({ id }));
    const subscription = await readSubscription();
    const cancelled = stripeSubscription({ id, status: "canceled" });

    await addSeat({
      subscription,
      current: cancelled,
      answer: async () => {
        await handle("deleted", id, async () => cancelled);
        return stripeSubscription({ id, seats: 2 });
      },
    });

    expect((await readSubscription()).active).toBe(false);
  });

  test("a yearly switch saved by the webhook ends the monthly retained tier", async () => {
    const id = "sub_app_yearly";
    const monthly = stripeSubscription({ id });
    await handle("created", id, async () => monthly);
    const retainedUntil = new Date(monthly.current_period_end * 1000);
    await prisma.subscription.update({
      where: { id },
      data: {
        apiPollRetainedTier: "medium",
        apiPollRetainedUntil: retainedUntil,
      },
    });

    // The invoice is unpaid, so the period has not moved
    await handle("updated", id, async () => monthly);
    expect(await readSubscription()).toMatchObject({
      apiPollRetainedTier: "medium",
      apiPollRetainedUntil: retainedUntil,
    });

    await handle("updated", id, async () => ({
      ...monthly,
      current_period_end: monthly.current_period_start + 365 * 86400,
    }));
    expect(await readSubscription()).toMatchObject({
      apiPollRetainedTier: null,
      apiPollRetainedUntil: null,
    });
  });
});
