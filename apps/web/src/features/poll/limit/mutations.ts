import "server-only";

import { prisma } from "@rallly/database";
import { Data, Effect } from "effect";
import type { DatabaseError } from "@/lib/effect/db";
import { fromPrisma, Transaction } from "@/lib/effect/db";
import { track } from "@/lib/posthog";
import { isOpenPollLimitEnabled } from "./constants";
import { countOpenPolls, getOpenPollUsage } from "./data";
import type { OpenPollUsage } from "./types";
import { getOpenPollLimit, getOpenPollTier, isAtOpenPollLimit } from "./utils";

/** The organizer already has as many open polls as their tier allows. */
export class OpenPollLimitError extends Data.TaggedError("OpenPollLimitError")<{
  usage: OpenPollUsage;
}> {}

/**
 * Whether the organizer can open one more poll in this scope. Call it inside
 * the transaction that opens the poll: it takes a lock held until that
 * transaction ends, so two concurrent creates can't both see the last slot.
 */
export const checkOpenPollCapacity = Effect.fn(
  "pollLimit.checkOpenPollCapacity",
)(function* ({
  userId,
  spaceId,
}: {
  userId: string;
  spaceId: string | null;
}): Effect.fn.Return<
  { ok: true } | { ok: false; usage: OpenPollUsage },
  DatabaseError,
  Transaction
> {
  const tx = yield* Transaction;

  if (!isOpenPollLimitEnabled) {
    return { ok: true };
  }

  const space = spaceId
    ? yield* fromPrisma(() =>
        tx.space.findUnique({
          where: { id: spaceId },
          select: { tier: true },
        }),
      )
    : null;
  const tier = getOpenPollTier(space?.tier ?? null);
  const limit = getOpenPollLimit({ tier, enabled: true });

  if (limit === null) {
    return { ok: true };
  }

  // $executeRaw because Prisma can't deserialize the void the lock returns.
  yield* fromPrisma(
    () =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`open_polls:${userId}:${spaceId ?? ""}`}))`,
  );

  const usage: OpenPollUsage = {
    tier,
    limit,
    openCount: yield* fromPrisma(() =>
      countOpenPolls({ db: tx, userId, spaceId }),
    ),
  };

  return isAtOpenPollLimit(usage) ? { ok: false, usage } : { ok: true };
});

/** Fails so the transaction that would open the poll rolls back. */
export const assertOpenPollCapacity = Effect.fn(
  "pollLimit.assertOpenPollCapacity",
)(function* (scope: { userId: string; spaceId: string | null }) {
  const capacity = yield* checkOpenPollCapacity(scope);
  if (!capacity.ok) {
    return yield* new OpenPollLimitError({ usage: capacity.usage });
  }
});

/**
 * Open polls a guest is about to hand over to an account. Read before the
 * hand-over, so `reportAdoptionOverLimit` can tell what it added.
 */
export function countAdoptableOpenPolls(
  where: { userId: string; spaceId: null } | { userId: string },
) {
  if (!isOpenPollLimitEnabled) {
    return Promise.resolve(0);
  }
  return prisma.poll.count({
    where: { ...where, status: "open", deleted: false },
  });
}

/**
 * Adopting guest polls is never blocked, so signing in can leave an
 * organizer over the limit. Reported so the open poll limit's log in
 * loophole (log out, create as a guest, log back in) can be measured.
 * Never throws: it runs inside sign in and setup.
 */
export async function reportAdoptionOverLimit({
  userId,
  spaceId,
  adoptedOpenCount,
  source,
}: {
  userId: string;
  spaceId: string;
  adoptedOpenCount: number;
  source: "login" | "setup" | "poll_page" | "claim";
}) {
  if (!isOpenPollLimitEnabled || adoptedOpenCount === 0) {
    return;
  }

  try {
    const space = await prisma.space.findUnique({
      where: { id: spaceId },
      select: { tier: true },
    });
    if (!space) {
      return;
    }

    const usage = await getOpenPollUsage({
      userId,
      spaceId,
      tier: getOpenPollTier(space.tier),
    });
    if (usage.limit === null || usage.openCount <= usage.limit) {
      return;
    }

    track(
      { id: userId, isGuest: false },
      {
        event: "poll_limit:adopted_over_limit",
        properties: {
          tier: usage.tier,
          open_count: usage.openCount,
          limit: usage.limit,
          adopted_open_count: adoptedOpenCount,
          over_by: usage.openCount - usage.limit,
          source,
        },
        groups: { space: spaceId },
      },
    );
  } catch {
    // Reporting only; adoption already succeeded.
  }
}
