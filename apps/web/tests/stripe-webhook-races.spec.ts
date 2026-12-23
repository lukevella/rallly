import { expect, test } from "@playwright/test";
import type { Stripe } from "@rallly/billing";
import { prisma } from "@rallly/database";
import { Effect, Layer } from "effect";
import { StripeClient } from "@/features/billing/service";
import { handleStripeWebhookEvent } from "@/features/billing/webhook/mutations";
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
      Effect.provide(Database.layer(() => prisma)),
    ),
  );
}

/** Starts an update whose fetch has begun but answers only on `finish`. */
async function startSlowUpdate(subscription: Stripe.Subscription) {
  const fetching = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Stripe.Subscription>();
  const handled = handle("updated", subscription.id, () => {
    fetching.resolve();
    return answer.promise;
  });
  await fetching.promise;
  // The fetch start is kept in milliseconds; the next one must be later.
  await new Promise((resolve) => setTimeout(resolve, 10));
  return {
    finish: () => {
      answer.resolve(subscription);
      return handled;
    },
  };
}

function lockWaiters() {
  return prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::int AS waiting FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'
  `.then(([row]) => row.waiting);
}

test("a slow fetch does not overwrite newer subscription data", async () => {
  const id = `sub_seats_${spaceId}`;
  await handle("created", id, async () => stripeSubscription({ id, seats: 5 }));

  const slow = await startSlowUpdate(stripeSubscription({ id, seats: 5 }));
  await handle("updated", id, async () =>
    stripeSubscription({ id, seats: 10 }),
  );
  await slow.finish();

  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  expect(row.quantity).toBe(10);
});

test("a slow fetch does not reactivate a cancelled subscription", async () => {
  const id = `sub_cancelled_${spaceId}`;
  await handle("created", id, async () => stripeSubscription({ id }));

  const slow = await startSlowUpdate(stripeSubscription({ id }));
  await handle("deleted", id, async () =>
    stripeSubscription({ id, status: "canceled" }),
  );
  await slow.finish();

  const row = await prisma.subscription.findUniqueOrThrow({
    where: { id },
    include: { space: true },
  });
  expect(row).toMatchObject({ active: false, status: "canceled" });
  expect(row.space.tier).toBe("hobby");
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
