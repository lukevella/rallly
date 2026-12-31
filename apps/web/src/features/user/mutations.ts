import "server-only";

import type { Prisma } from "@rallly/database";
import { Clock, Data, Effect } from "effect";
import { isOwnAvatarKey } from "@/features/user/utils";
import { SESSION_TTL_SECONDS } from "@/lib/auth-config";
import { fromAuthAdapter } from "@/lib/effect/auth-adapter";
import { query, transaction, txQuery } from "@/lib/effect/db";
import { deleteStoredAsset } from "@/lib/storage/asset-upload";

/** Deleting an object from storage rejected; `cause` is the S3 error. */
class AvatarDeleteError extends Data.TaggedError("AvatarDeleteError")<{
  cause: unknown;
}> {}

// There are deliberately no self-profile mutations (name, image,
// localization) here. Writes whose target user is defined by the session
// belong in actions.ts, where they call Better-Auth's updateUser endpoint
// directly — it refreshes the session snapshot in secondary storage and the
// session cookie cache in one step. Mutations only hold writes that target
// an arbitrary userId.

// Role changes must go through Better-Auth's internal adapter so the user
// snapshot cached in each session (secondary storage) gets refreshed — a bare
// Prisma write leaves every active session on the old role, and Better-Auth's
// own permission checks (e.g. banUser) read the session, not the database.
// The admin plugin's setRole endpoint is not used because it authorizes
// against the caller's possibly stale session — authorization is the caller's
// responsibility.
export const updateUserRole = Effect.fn("user.updateUserRole")(function* ({
  userId,
  role,
}: {
  userId: string;
  role: "user" | "admin";
}) {
  const updatedAt = new Date(yield* Clock.currentTimeMillis);

  yield* fromAuthAdapter((adapter) =>
    adapter.updateUser(userId, { role, updatedAt }),
  );
});

// Bans must go through Better-Auth rather than Prisma so the user's sessions
// are actually revoked — with secondary storage enabled, sessions live in
// Redis, not the Session table, and only Better-Auth's own APIs delete those
// keys. A bare `banned: true` write leaves the user logged in until their
// session expires. The admin plugin's banUser endpoint is deliberately not
// used: it authorizes against the caller's session snapshot rather than the
// database, and the moderation auto-ban runs without an admin session at all.
// Authorization is the caller's responsibility. Callers that ban for abuse
// also cancel the user's subscriptions; billing cannot be imported here
// without a feature cycle.

export const banUser = Effect.fn("user.banUser")(function* ({
  userId,
  reason,
}: {
  userId: string;
  reason?: string;
}) {
  const now = new Date(yield* Clock.currentTimeMillis);

  yield* fromAuthAdapter((adapter) =>
    adapter.updateUser(userId, {
      banned: true,
      banReason: reason ?? null,
      updatedAt: now,
    }),
  );

  yield* fromAuthAdapter((adapter) => adapter.deleteUserSessions(userId));

  yield* query((db) =>
    db.user.update({
      where: { id: userId },
      data: { bannedAt: now },
    }),
  );
});

export const unbanUser = Effect.fn("user.unbanUser")(function* ({
  userId,
}: {
  userId: string;
}) {
  const updatedAt = new Date(yield* Clock.currentTimeMillis);

  yield* fromAuthAdapter((adapter) =>
    adapter.updateUser(userId, {
      banned: false,
      banReason: null,
      banExpires: null,
      updatedAt,
    }),
  );

  yield* query((db) =>
    db.user.update({
      where: { id: userId },
      data: { bannedAt: null },
    }),
  );
});

/**
 * Deletes the account, the events it hosts and the spaces it owns with
 * everything in them. The user's polls in other people's spaces stay there
 * without an owner. Returns the spaces with polls left like that.
 */
export const deleteUserRecord = Effect.fn("user.deleteUserRecord")(function* ({
  userId,
}: {
  userId: string;
}) {
  // The account first and then its spaces, the order whoever creates
  // something in a space locks them in: nothing can be added behind this.
  yield* txQuery(
    (tx) => tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`,
  );
  const spaces = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM spaces WHERE owner_id = ${userId} ORDER BY id FOR UPDATE
    `,
  );

  // Deleting a space only unlinks its polls.
  yield* txQuery((tx) =>
    tx.poll.deleteMany({
      where: { spaceId: { in: spaces.map(({ id }) => id) } },
    }),
  );

  // Without this they would go with the account, as the user's events do,
  // wherever they are. Nobody is told about those. Polls outside a space go
  // too, and the rest in the user's own spaces goes with those.
  const polls = yield* txQuery((tx) =>
    tx.poll.updateManyAndReturn({
      where: { userId, spaceId: { not: null }, deleted: false },
      data: { userId: null },
      select: { spaceId: true },
    }),
  );
  yield* txQuery((tx) =>
    tx.eventType.updateMany({
      where: { hostId: userId, deleted: false },
      data: { hostId: null },
    }),
  );
  yield* txQuery((tx) =>
    tx.sheet.updateMany({
      where: { hostId: userId, deleted: false },
      data: { hostId: null },
    }),
  );

  // A poll booked as one of the events that go, whoever owns it, has no date
  // any more. Closed, it can be reopened.
  const closedPolls = yield* txQuery((tx) =>
    tx.poll.updateManyAndReturn({
      where: {
        status: "scheduled",
        deleted: false,
        spaceId: { not: null },
        scheduledEvent: { userId },
      },
      data: {
        status: "closed",
        closedReason: "manual",
        scheduledEventId: null,
      },
      select: { id: true },
    }),
  );
  // Written here rather than with `recordPollActivities`: the activity feature
  // depends on this one. The scheduled delivery run sends poll.closed.
  yield* txQuery((tx) =>
    tx.pollActivity.createMany({
      data: closedPolls.map(({ id }) => ({
        pollId: id,
        type: "poll_closed" as const,
        payload: { reason: "manual" },
      })),
    }),
  );

  yield* txQuery((tx) => tx.user.delete({ where: { id: userId } }));

  const ownSpaceIds = new Set(spaces.map(({ id }) => id));
  const spaceIds = new Set(
    polls.flatMap(({ spaceId }) =>
      spaceId && !ownSpaceIds.has(spaceId) ? [spaceId] : [],
    ),
  );
  return { spaceIds: [...spaceIds] };
});

// Sessions are revoked through Better-Auth's internal adapter for the same
// reason as bans: with secondary storage they live in Redis, and only
// Better-Auth's own APIs delete those keys.
//
// A storage failure is a defect carrying the S3 error itself, so `runEffect`
// rethrows it exactly as the Promise version threw it and the user row stays
// for the caller to retry.
//
// Returns the spaces left with unassigned polls. The caller passes
// them to `queueContentUnassignedEmails`: space imports this feature.
export const hardDeleteUser = Effect.fn("user.hardDeleteUser")(
  function* ({ userId }: { userId: string }) {
    yield* fromAuthAdapter((adapter) => adapter.deleteUserSessions(userId));

    // The avatar lives in object storage, outside the cascade. Only an object
    // this user uploaded is deleted: the column is owner-writable and may name
    // an external URL (OAuth provider avatars) or someone else's object.
    const user = yield* query((db) =>
      db.user.findUnique({
        where: { id: userId },
        select: { image: true },
      }),
    );

    const image = user?.image;
    if (image && isOwnAvatarKey({ key: image, userId })) {
      yield* Effect.tryPromise({
        try: () => deleteStoredAsset(image),
        catch: (cause) => new AvatarDeleteError({ cause }),
      });
    }

    // Cascades cover the rest of what the user owns, such as their events,
    // polls outside a space and private contacts. Everything on other people's polls
    // and events (participants, votes, invites, activity log) is that record's
    // data, not the account's — deletion never mutates it, so finalized
    // outcomes, attendance, and activity history can't change when an account
    // disappears. The FK SetNulls unlink participants and event invites;
    // PollActivity's soft refs persist as inert identity that resolves to nothing.
    return yield* transaction(deleteUserRecord({ userId }), {
      timeout: 30_000,
    });
  },
  Effect.catchTag("AvatarDeleteError", (error) => Effect.die(error.cause)),
);

const DELETE_ORPHANED_ANONYMOUS_USERS_BATCH_SIZE = 500;

// Hard ceiling on one invocation. The job runs hourly, so capacity is
// 500/hour against an arrival rate well under that — the cap exists so a
// run's cost stays flat regardless of how much backlog is waiting, rather
// than to keep pace on its own. An unbounded loop is what timed out when
// the cron was first enabled: the eligibility predicate spans fifteen
// relations, so re-deriving it per batch is the dominant cost, and a large
// backlog made the number of derivations unbounded too.
//
// A backlog therefore drains over hours rather than in one run, which is
// the intended behaviour: this job maintains a steady state. A one-time
// accumulation (a migration backfill, a long outage) wants a supervised
// drain, not a bigger ceiling here.
const DELETE_ORPHANED_ANONYMOUS_USERS_MAX_PER_RUN = 500;

/**
 * Delete orphaned anonymous guest users: guests that own no resources and
 * haven't been seen for longer than the session length.
 *
 * Two guards, both required:
 *  - The `lastSeenAt` window IS the liveness check. Prod sessions live in
 *    Redis, so we can't probe them at delete time. What rules out a live
 *    session is the session TTL: it equals this window, so any session
 *    belonging to a guest below the cutoff has already expired. `lastSeenAt`
 *    is a lower bound on that expiry, not a record of it — a returning guest
 *    gets a fresh session, and `session.create` writes `lastSeenAt`, lifting
 *    them back above the cutoff. Note the value can also predate any session
 *    at all: rows carrying the column's backfill default were never observed,
 *    so read a stale `lastSeenAt` as "no session since", not "last active at".
 *  - The resource filter guards the cascade. A guest's polls/comments are
 *    onDelete: Cascade, so deleting one who still owns a live poll would
 *    destroy everyone's votes/comments.
 *
 * `scheduledEventInvites` is the invitee link (invitee_id, SetNull); a guest
 * on that relation is a live participant elsewhere and must be retained.
 *
 * The filter below is the canonical list of guarded relations, and it must
 * stay exhaustive: every `onDelete: Cascade` relation on `User` is inside
 * this delete's blast radius. `scripts/check-user-cascade-relations.mjs`
 * fails CI when the schema grows one that is neither guarded here nor
 * recorded as deliberately ignored (auth plumbing — sessions, accounts,
 * notification preferences — which every guest has and which hold no data
 * worth keeping).
 *
 * Most of these can't be reached by an anonymous guest today: the
 * user-create hook in `lib/auth.ts` returns early for anonymous users, so no
 * space is provisioned and the space-scoped relations stay empty. That is an
 * application-code invariant, not a database constraint, so the filter does
 * not rely on it holding.
 */
export const deleteOrphanedAnonymousUsers = Effect.fn(
  "user.deleteOrphanedAnonymousUsers",
)(function* () {
  const cutoff = new Date(
    (yield* Clock.currentTimeMillis) - SESSION_TTL_SECONDS * 1000,
  );

  // Both guards live here so read and delete share exactly one predicate.
  const orphanedAnonymousFilter = {
    isAnonymous: true,
    lastSeenAt: { lt: cutoff },
    polls: { none: {} },
    comments: { none: {} },
    participants: { none: {} },
    scheduledEventInvites: { none: {} },
    scheduledEvents: { none: {} },
    hostedEventTypes: { none: {} },
    hostedSheets: { none: {} },
    spaces: { none: {} },
    memberOf: { none: {} },
    spaceMemberInvites: { none: {} },
    subscriptions: { none: {} },
    paymentMethods: { none: {} },
    calendarConnections: { none: {} },
    conferencingConnections: { none: {} },
    credentials: { none: {} },
    createdContacts: { none: {} },
    createdContactGroups: { none: {} },
  } satisfies Prisma.UserWhereInput;

  let deleted = 0;

  while (deleted < DELETE_ORPHANED_ANONYMOUS_USERS_MAX_PER_RUN) {
    const batch = yield* query((db) =>
      db.user.findMany({
        where: orphanedAnonymousFilter,
        select: { id: true },
        // Without an order Prisma sorts by id, and the planner walks the whole
        // users primary key expecting orphans to be common. Ordering on
        // last_seen_at scans only the idle anonymous range of its index.
        orderBy: { lastSeenAt: "asc" },
        take: Math.min(
          DELETE_ORPHANED_ANONYMOUS_USERS_BATCH_SIZE,
          DELETE_ORPHANED_ANONYMOUS_USERS_MAX_PER_RUN - deleted,
        ),
      }),
    );

    if (batch.length === 0) {
      break;
    }

    // Re-apply the guards at delete time, not just id: a poll/comment/invite
    // created — or an account linked out of anonymous — between this snapshot
    // and the delete would otherwise be cascaded away. Any batched id that
    // fails the re-check is simply left for the next findMany to exclude.
    const { count } = yield* query((db) =>
      db.user.deleteMany({
        where: {
          AND: [
            orphanedAnonymousFilter,
            { id: { in: batch.map((u) => u.id) } },
          ],
        },
      }),
    );

    deleted += count;

    // A batch can select rows that the re-check then rejects, and a fully
    // rejected batch leaves `deleted` unmoved. Those rows no longer match the
    // filter, so the next pass excludes them — but only once the write that
    // disqualified them is visible here, so stop rather than risk re-selecting
    // the same batch indefinitely. The next scheduled run picks up the rest.
    if (count < batch.length) {
      break;
    }
  }

  return deleted;
});
