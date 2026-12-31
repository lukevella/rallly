import "server-only";

import { Prisma } from "@rallly/database";
import { sendNewPollEmail } from "@rallly/emails/templates/new-poll";
import type { WideEvent } from "@rallly/logger";
import { createLogger } from "@rallly/logger";
import { absoluteUrl, shareUrl } from "@rallly/utils/absolute-url";
import { nanoid } from "@rallly/utils/nanoid";
import { Cause, Clock, Data, Effect } from "effect";
import { revalidatePath, updateTag } from "next/cache";
import { getInstanceBranding } from "@/emails/branding";
import { recordPollActivities } from "@/features/activity/mutations";
import { getPollChanges } from "@/features/activity/utils";
import { isBillingEnabled } from "@/features/billing/constants";
import { resolveSpaceTier } from "@/features/billing/utils";
import {
  removeCalendarEntryAfterCancel,
  requestCalendarEntryRemoval,
} from "@/features/calendars/entry/mutations";
import {
  getConnectedConferencingProviders,
  parsePollConferencing,
} from "@/features/conferencing/data";
import type { PollConferencing } from "@/features/conferencing/schema";
import { moderatedLinkText } from "@/features/conferencing/utils";
import { moderateContent } from "@/features/moderation/mutations";
import { MAX_POLL_OPTIONS } from "@/features/poll/constants";
import {
  assertOpenPollCapacity,
  checkOpenPollCapacity,
  countAdoptableOpenPolls,
  reportAdoptionOverLimit,
} from "@/features/poll/limit/mutations";
import type { OpenPollUsage } from "@/features/poll/limit/types";
import type { ResultsVisibility } from "@/features/poll/schema";
import {
  getLegacyDateOptionFixes,
  getResultsVisibility,
  normalizeEmail,
  resolveEditEntryTimeZone,
  resolveEditedPollZones,
  resolveHideParticipants,
  resolvePrivacySettings,
  resolveResultsVisibilityInput,
  toCreatedPollTimes,
  toResultsVisibilityColumns,
} from "@/features/poll/utils";
import { scheduledEventTag } from "@/features/scheduled-event/constants";
import { sendScheduledEventCanceledEmails } from "@/features/scheduled-event/mutations";
import {
  lockAssignee,
  lockMembership,
} from "@/features/space/member/mutations";
import type { SpaceTier } from "@/features/space/schema";
import type {
  AuthorizedSpaceId,
  SpaceContentScope,
} from "@/features/space/types";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { dedupeTimeSlots } from "@/lib/datetime/slot-generator";
import {
  wallTimeDiffInMinutes,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import { fromPrisma, query, transaction, txQuery } from "@/lib/effect/db";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import { createRateLimitGuard } from "@/lib/rate-limit";
import { escapeLikePattern } from "@/lib/utils/escape-like-pattern";
import { getPollEditState, managedPollsWhere, pollsWhere } from "./data";
import type {
  CreatePollInput,
  DeletePollsInput,
  UpdatePollInput,
} from "./schema";

/** No live poll has this id, or the caller cannot reach it. */
export class PollNotFoundError extends Data.TaggedError("PollNotFoundError") {}

/** The poll has another organizer by now, or is not in the space. */
export class PollOwnerChangedError extends Data.TaggedError(
  "PollOwnerChangedError",
) {}

/** The poll was scheduled, rebooked or reopened since the caller saw it. */
export class PollChangedError extends Data.TaggedError("PollChangedError") {}

/**
 * The poll names a conferencing provider the account that mints its meeting
 * has not connected: a stale form after a disconnect in another tab.
 */
export class ConferencingNotConnectedError extends Data.TaggedError(
  "ConferencingNotConnectedError",
) {}

/** The poll creation or edit rate limit refused the request. */
export class PollRateLimitedError extends Data.TaggedError(
  "PollRateLimitedError",
) {}

/** The organizer already has as many open polls as their tier allows. */
export class OpenPollLimitReachedError extends Data.TaggedError(
  "OpenPollLimitReachedError",
)<{ usage: OpenPollUsage }> {}

/** An edit names an option to delete that the poll doesn't have. */
export class PollOptionNotFoundError extends Data.TaggedError(
  "PollOptionNotFoundError",
) {}

/** An edit adds options that don't fit the poll. */
export class InvalidPollOptionsError extends Data.TaggedError(
  "InvalidPollOptionsError",
)<{ message: string }> {}

/** An edit sets a display zone on a poll whose times have no time zone. */
export class DisplayTimeZoneNotSupportedError extends Data.TaggedError(
  "DisplayTimeZoneNotSupportedError",
) {}

/** An edit would leave the poll with more options than allowed. */
export class TooManyPollOptionsError extends Data.TaggedError(
  "TooManyPollOptionsError",
) {}

/**
 * A Promise dependency that is not a mutation and whose failure no caller
 * branches on (branding, the mailer). A rejection becomes a defect carrying
 * the error itself, which `runEffect` rethrows as that error.
 */
function fromPromise<A>(thunk: () => PromiseLike<A>) {
  return Effect.tryPromise({ try: thunk, catch: (cause) => cause }).pipe(
    Effect.orDie,
  );
}

const nowDate = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => new Date(millis)),
);

export type PollOption = {
  startTime: Date;
  duration: number;
};

export type CreatePollParams = {
  userId: string;
  title: string;
  description?: string;
  location?: string;
  conferencing?: PollConferencing;
  timeZone?: string;
  displayTimeZone?: string | null;
  requireParticipantEmail?: boolean;
  hideParticipants?: boolean;
  resultsVisibility?: ResultsVisibility;
  disableComments?: boolean;
  allowTentativeVotes?: boolean;
  options: PollOption[];
  spaceId: AuthorizedSpaceId;
};

// The shape the API routes serialize; keep it in sync with
// `getPollWithOptions` in data.ts so create, close and get return one poll.
const pollResponseSelect = {
  id: true,
  title: true,
  description: true,
  location: true,
  conferencing: true,
  timeZone: true,
  displayTimeZone: true,
  floating: true,
  status: true,
  kind: true,
  createdAt: true,
  updatedAt: true,
  requireParticipantEmail: true,
  hideParticipants: true,
  hideScores: true,
  resultsVisibility: true,
  disableComments: true,
  allowTentativeVotes: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
    },
  },
  options: {
    select: {
      id: true,
      startTime: true,
      duration: true,
    },
    orderBy: {
      startTime: "asc",
    },
  },
  _count: {
    select: {
      participants: true,
    },
  },
} satisfies Prisma.PollSelect;

const toPollResponse = <
  T extends {
    id: string;
    conferencing: Prisma.JsonValue | null;
    _count: { participants: number };
  },
>({
  _count,
  conferencing,
  ...poll
}: T) => ({
  ...poll,
  conferencing: parsePollConferencing(conferencing, { pollId: poll.id }),
  participantCount: _count.participants,
});

/**
 * Creates a poll for the API: options arrive as instants and the space is
 * proven by the API key. Fails with `OpenPollLimitReachedError` when the
 * organizer is at their open poll limit, and with `NotSpaceMemberError` when
 * they have left the space.
 */
export const createPoll = Effect.fn("poll.createPoll")(function* ({
  userId,
  title,
  description,
  location,
  conferencing,
  timeZone,
  displayTimeZone = null,
  requireParticipantEmail,
  hideParticipants,
  resultsVisibility = "always",
  disableComments,
  allowTentativeVotes,
  options,
  spaceId,
}: CreatePollParams) {
  const kind = options.some((o) => o.duration > 0) ? "time" : "date";

  const poll = yield* transaction(
    Effect.gen(function* () {
      yield* lockMembership({ spaceId, userId });
      yield* assertOpenPollCapacity({ userId, spaceId });

      const poll = yield* txQuery((tx) =>
        tx.poll.create({
          data: {
            id: nanoid(),
            title,
            description,
            location,
            conferencing,
            // Options arrive as instants, so a poll created here is never
            // floating. Times sent with offsets were normalized to UTC,
            // which is then the zone they were entered in.
            timeZone: kind === "time" ? (timeZone ?? "UTC") : timeZone,
            displayTimeZone: kind === "time" ? displayTimeZone : null,
            floating: false,
            requireParticipantEmail,
            ...toResultsVisibilityColumns(resultsVisibility),
            ...resolvePrivacySettings({
              resultsVisibility,
              hideParticipants,
              disableComments,
            }),
            allowTentativeVotes,
            userId,
            spaceId,
            kind,
            options: { createMany: { data: options } },
          },
          select: pollResponseSelect,
        }),
      );

      yield* recordPollActivities([
        {
          pollId: poll.id,
          type: "poll_created",
          userId,
          payload: { title },
        },
      ]);

      return poll;
    }),
  ).pipe(
    Effect.catchTag("OpenPollLimitError", ({ usage }) =>
      Effect.fail(new OpenPollLimitReachedError({ usage })),
    ),
  );

  scheduleWebhookDispatch({ pollId: poll.id });

  return toPollResponse(poll);
});

/**
 * Closes a poll manually. Idempotent: closing an already-closed poll returns
 * the poll unchanged without altering its `closedReason` (so a poll auto-closed
 * by the cron job keeps `closedReason: "auto"`). A scheduled poll is final and
 * is returned unchanged too. Returns `null` when the poll
 * does not exist in the space, letting the caller surface a 404.
 *
 * `userId` attributes the activity event when the actor is known; API key
 * callers act as the space rather than a user and leave it unset.
 */
export const closePoll = Effect.fn("poll.closePoll")(function* ({
  pollId,
  spaceId,
  userId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
  userId?: string;
}) {
  const result = yield* transaction(
    Effect.gen(function* () {
      // The lock scheduling takes, so a booking that commits while this runs
      // is seen below instead of being overwritten with "closed".
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`,
      );

      const poll = yield* txQuery((tx) =>
        tx.poll.findFirst({
          where: {
            id: pollId,
            spaceId,
            deletedAt: null,
          },
          select: pollResponseSelect,
        }),
      );

      if (!poll) {
        return null;
      }

      if (poll.status === "closed" || poll.status === "scheduled") {
        return { poll, closed: false };
      }

      const closedPoll = yield* txQuery((tx) =>
        tx.poll.update({
          where: { id: pollId },
          data: { status: "closed", closedReason: "manual" },
          select: pollResponseSelect,
        }),
      );

      yield* recordPollActivities([
        {
          pollId,
          type: "poll_closed",
          userId: userId ?? null,
          payload: { reason: "manual" },
        },
      ]);

      return { poll: closedPoll, closed: true };
    }),
  );

  if (!result) {
    return null;
  }

  if (result.closed) {
    scheduleWebhookDispatch({ pollId });
  }

  return toPollResponse(result.poll);
});

/**
 * Muting is a per-owner notification preference, so the scope is the owner's
 * userId rather than a space.
 */
export const setPollMuted = Effect.fn("poll.setPollMuted")(function* ({
  pollId,
  userId,
  muted,
}: {
  pollId: string;
  userId: string;
  muted: boolean;
}) {
  const { count } = yield* query((db) =>
    db.poll.updateMany({
      where: {
        id: pollId,
        userId,
        deletedAt: null,
      },
      data: { muted },
    }),
  );

  if (count === 0) {
    return { ok: false as const, reason: "notFound" as const };
  }

  return { ok: true as const };
});

export const deletePoll = Effect.fn("poll.deletePoll")(function* ({
  pollId,
  spaceId,
  userId,
}: {
  pollId: string;
  /**
   * Required by callers that proved only the space (API keys). Callers that
   * authorized the poll itself omit it, which also reaches polls outside
   * any space.
   */
  spaceId?: AuthorizedSpaceId;
  /** The actor, or null when it is unknown (API keys are not a person). */
  userId: string | null;
}) {
  const now = yield* nowDate;

  const deleted = yield* transaction(
    Effect.gen(function* () {
      // Conditional so two concurrent deletes record one transition, not two.
      const { count } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: {
            id: pollId,
            deletedAt: null,
            ...(spaceId ? { spaceId } : {}),
          },
          data: { deleted: true, deletedAt: now },
        }),
      );

      if (count === 0) {
        return false;
      }

      yield* recordPollActivities([
        { pollId, type: "poll_deleted", userId, payload: {} },
      ]);

      return true;
    }),
  );

  if (!deleted) {
    return null;
  }

  scheduleWebhookDispatch({ pollId });

  return { id: pollId };
});

/** More polls match than were confirmed. Fails so nothing is deleted. */
class MoreThanConfirmedError extends Data.TaggedError(
  "MoreThanConfirmedError",
)<{ count: number }> {}

/**
 * Deletes ticked polls, or everything matching the list's filters. The scope
 * is what the actor can manage, so neither mode reaches a poll they can't.
 * The cutoff compares clocks of different servers, so it can let a late poll
 * through: deleting more than was confirmed rolls back and returns the real
 * count to confirm instead.
 */
export const deletePolls = Effect.fn("poll.deletePolls")(function* ({
  scope,
  userId,
  selection,
}: {
  scope: SpaceContentScope;
  userId: string;
  selection:
    | Omit<Extract<DeletePollsInput, { mode: "some" }>, "spaceId">
    | Omit<Extract<DeletePollsInput, { mode: "all" }>, "spaceId">;
}) {
  const where =
    selection.mode === "some"
      ? {
          ...managedPollsWhere(scope),
          deletedAt: null,
          id: { in: selection.ids },
        }
      : {
          ...pollsWhere({
            scope,
            status: selection.status,
            q: selection.q,
            member: selection.member,
          }),
          id: { notIn: selection.excludedIds },
          // A poll changed since the list was read may never have been on
          // it, so it stays.
          updatedAt: { lte: selection.asOf },
        };

  const now = yield* nowDate;

  const deletion = yield* transaction(
    Effect.gen(function* () {
      const polls = yield* txQuery((tx) =>
        tx.poll.findMany({ where, select: { id: true } }),
      );
      if (selection.mode === "all" && polls.length > selection.confirmedCount) {
        return yield* new MoreThanConfirmedError({ count: polls.length });
      }
      if (polls.length === 0) {
        return { ok: true as const, ids: [] };
      }
      // The write rechecks the whole filter, so a poll closed, edited or
      // deleted by another request since the read stays as it is, and only
      // the rows this request changed get an activity.
      const deleted = yield* txQuery((tx) =>
        tx.poll.updateManyAndReturn({
          where: { AND: [where, { id: { in: polls.map(({ id }) => id) } }] },
          data: { deleted: true, deletedAt: now },
          select: { id: true },
        }),
      );
      const ids = deleted.map(({ id }) => id);
      if (ids.length === 0) {
        return { ok: true as const, ids };
      }
      yield* recordPollActivities(
        ids.map((pollId) => ({
          pollId,
          type: "poll_deleted" as const,
          userId,
          payload: {},
        })),
      );
      return { ok: true as const, ids };
    }),
  ).pipe(
    Effect.catchTag("MoreThanConfirmedError", ({ count }) =>
      Effect.succeed({
        ok: false as const,
        reason: "count_changed" as const,
        count,
      }),
    ),
  );

  if (!deletion.ok) {
    return deletion;
  }

  // Delivery is scoped to the space, so one dispatch covers every poll.
  const [firstPollId] = deletion.ids;
  if (firstPollId) {
    scheduleWebhookDispatch({ pollId: firstPollId });
  }

  return { ok: true, count: deletion.ids.length } as const;
});

/**
 * Assigns a user's space-less polls to the given space. Guest linking can
 * migrate polls before the user has a space (the linking runs ahead of
 * space provisioning on sign-up, and an existing account may have lost all
 * its spaces), so every place that creates a user's space adopts them.
 */
export const adoptOrphanedPolls = Effect.fn("poll.adoptOrphanedPolls")(
  function* ({
    userId,
    spaceId,
    source,
  }: {
    userId: string;
    spaceId: string;
    source: "setup" | "poll_page";
  }) {
    const adoptedOpenCount = yield* fromPrisma(() =>
      countAdoptableOpenPolls({
        userId,
        spaceId: null,
      }),
    );

    yield* query((db) =>
      db.poll.updateMany({
        where: {
          userId,
          spaceId: null,
        },
        data: {
          spaceId,
        },
      }),
    );

    // Never rejects: it is reporting only.
    yield* Effect.promise(() =>
      reportAdoptionOverLimit({
        userId,
        spaceId,
        adoptedOpenCount,
        source,
      }),
    );
  },
);

/**
 * Marks inactive polls as deleted. A poll is inactive when every date has
 * passed at least 30 days ago and there has been no activity (poll edits,
 * participant responses, new comments) in the last 30 days. This guarantees
 * polls are kept for at least 30 days after their final date, and activity
 * extends that.
 * Only marks polls as deleted if they belong to spaces without an active
 * subscription or if they don't have a space associated with them.
 *
 * Does nothing without billing: every space then has the paid retention
 * whatever its stored tier says (see `resolveSpaceTier`).
 */
export const deleteInactivePolls = Effect.fn("poll.deleteInactivePolls")(
  function* () {
    if (!isBillingEnabled) {
      return 0;
    }

    const now = yield* nowDate;
    // Define the 30-day threshold once
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Mark inactive polls as deleted in a single query
    const { count: markedDeleted } = yield* query((db) =>
      db.poll.updateMany({
        where: {
          deleted: false,
          // All poll dates passed at least 30 days ago
          options: {
            none: {
              startTime: { gt: thirtyDaysAgo },
            },
          },
          // We don't delete polls that belong to a space with an active subscription
          OR: [
            { spaceId: null },
            {
              space: {
                tier: {
                  not: "pro",
                },
              },
            },
          ],
          // Poll is inactive: not edited, and no participant activity (new or
          // updated responses) or new comments in the last 30 days
          updatedAt: { lt: thirtyDaysAgo },
          participants: {
            none: { updatedAt: { gte: thirtyDaysAgo } },
          },
          comments: {
            none: { createdAt: { gte: thirtyDaysAgo } },
          },
        },
        data: {
          deleted: true,
          deletedAt: now,
        },
      }),
    );

    return markedDeleted;
  },
);

const AUTO_CLOSE_POLLS_BATCH_SIZE = 500;
// Well inside the house-keeping route's maxDuration.
const AUTO_CLOSE_POLLS_BUDGET_MS = 120_000;

/**
 * Closes polls whose options have all ended — i.e. no option ends in the
 * future, where an option ends at start_time + duration (all-day options, with
 * duration 0, are treated as ending 24h after their start). Closing is
 * non-destructive: the poll becomes read-only but is preserved.
 *
 * Raw SQL because the option-end comparison (start_time + duration) can't be
 * expressed in a Prisma `where`. It also deliberately does not touch
 * `updated_at`, so closing a poll doesn't reset the inactivity clock that
 * delete-inactive-polls keys off. RETURNING feeds the activity writes, which
 * commit in the same transaction as the closes.
 *
 * Finding due polls reads the options table once and groups it by poll.
 * Probing the options of each open poll instead is a random read per poll,
 * which took up to a minute on a cold cache. The scan still takes seconds, so
 * it runs outside any transaction. The closes then go in batches by primary
 * key, each its own short transaction that re-checks the condition, so a poll
 * reopened or given a new option since the scan stays open. Short transactions
 * also keep each batch inside the webhook fan-out's overlap window. Stops
 * starting batches after `budgetMs`; any remainder is picked up by the next
 * run.
 */
export const autoClosePolls = Effect.fn("poll.autoClosePolls")(function* ({
  batchSize = AUTO_CLOSE_POLLS_BATCH_SIZE,
  budgetMs = AUTO_CLOSE_POLLS_BUDGET_MS,
}: {
  batchSize?: number;
  budgetMs?: number;
} = {}) {
  const startedAt = yield* Clock.currentTimeMillis;
  let totalClosed = 0;

  const isOpen = Prisma.sql`p.status = 'open' AND p.deleted = false`;

  const hasEnded = Prisma.sql`
    o.start_time + (CASE WHEN o.duration_minutes = 0
      THEN interval '24 hours'
      ELSE make_interval(mins => o.duration_minutes) END) <= (now() AT TIME ZONE 'UTC')
  `;

  const due = yield* query(
    (db) => db.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM polls p
      JOIN options o ON o.poll_id = p.id
      WHERE ${isOpen}
      GROUP BY p.id
      HAVING bool_and(${hasEnded})
    `,
  );

  for (let i = 0; i < due.length; i += batchSize) {
    if ((yield* Clock.currentTimeMillis) - startedAt >= budgetMs) {
      break;
    }

    const ids = due.slice(i, i + batchSize).map(({ id }) => id);

    const closed = yield* transaction(
      Effect.gen(function* () {
        // FOR UPDATE conflicts with the KEY SHARE lock an option insert
        // takes on its poll, so this waits out in-flight inserts and the
        // UPDATE's fresh snapshot sees them. Ordered so overlapping runs
        // can't deadlock.
        yield* txQuery(
          (tx) => tx.$queryRaw`
            SELECT p.id FROM polls p
            WHERE p.id = ANY(${ids})
            ORDER BY p.id
            FOR UPDATE
          `,
        );

        const rows = yield* txQuery(
          (tx) => tx.$queryRaw<{ id: string }[]>`
            UPDATE polls p
            SET status = 'closed', closed_reason = 'auto'
            WHERE p.id = ANY(${ids})
              AND ${isOpen}
              AND EXISTS (SELECT 1 FROM options o WHERE o.poll_id = p.id)
              AND NOT EXISTS (
                SELECT 1 FROM options o
                WHERE o.poll_id = p.id AND NOT (${hasEnded})
              )
            RETURNING p.id
          `,
        );

        yield* recordPollActivities(
          rows.map(({ id }) => ({
            pollId: id,
            type: "poll_closed" as const,
            userId: null,
            payload: { reason: "auto" as const },
          })),
        );

        return rows.length;
      }),
      { timeout: 30_000 },
    );

    totalClosed += closed;
  }

  return totalClosed;
});

const REMOVE_DELETED_POLLS_BATCH_SIZE = 100;

/**
 * Remove polls and corresponding data that have been marked deleted for more than 7 days.
 */
export const removeDeletedPolls = Effect.fn("poll.removeDeletedPolls")(
  function* () {
    // First get the ids of all the polls that have been marked as deleted for at least 7 days
    let totalDeletedPolls = 0;

    const sevenDaysAgo = new Date(
      (yield* Clock.currentTimeMillis) - 7 * 24 * 60 * 60 * 1000,
    );

    for (;;) {
      const batch = yield* query((db) =>
        db.poll.findMany({
          where: {
            deleted: true,
            deletedAt: {
              lt: sevenDaysAgo,
            },
          },
          select: { id: true },
          take: REMOVE_DELETED_POLLS_BATCH_SIZE,
        }),
      );

      if (batch.length === 0) {
        break;
      }

      const deleted = yield* query((db) =>
        db.poll.deleteMany({
          where: {
            id: { in: batch.map((poll) => poll.id) },
          },
        }),
      );

      totalDeletedPolls += deleted.count;
    }

    return totalDeletedPolls;
  },
);

/**
 * The invite page renders a poll's responses and comments. Nothing it reads
 * is cached, so this only makes the action response carry a fresh render of
 * the page that called it, the poll's own page included, and drops the
 * router's copy.
 */
export const revalidatePollPages = Effect.fn("poll.revalidatePollPages")(
  function* () {
    yield* Effect.sync(() => {
      // "layout" so the nested /vote route is covered too; as a "page" it
      // would keep serving a response the viewer has just deleted.
      revalidatePath("/invite/[urlId]", "layout");
    });
  },
);

/**
 * Moves a guest's poll to the account that proved its recovery email, into
 * that account's space, with the guest's own response, comments and activity
 * on it. True when the poll already belongs to that account. False when it is
 * gone, in another account, or was created with another email.
 */
export const claimGuestPoll = Effect.fn("poll.claimGuestPoll")(function* ({
  pollId,
  userId,
  email,
  spaceId,
}: {
  pollId: string;
  userId: string;
  email: string;
  spaceId: string;
}) {
  // A claim already made, from another tab or a back navigation, succeeds.
  const ownsPoll = query((db) =>
    db.poll.findFirst({
      where: { id: pollId, deleted: false, userId },
      select: { id: true },
    }),
  ).pipe(Effect.map((poll) => !!poll));

  if (yield* ownsPoll) {
    return true;
  }

  const claimed = yield* transaction(
    Effect.gen(function* () {
      const poll = yield* txQuery((tx) =>
        tx.poll.findFirst({
          where: {
            id: pollId,
            deleted: false,
            user: { isAnonymous: true },
            recoveryEmail: {
              equals: escapeLikePattern(email),
              mode: "insensitive",
            },
          },
          select: { userId: true, status: true },
        }),
      );

      if (!poll?.userId) {
        return null;
      }
      const guestId = poll.userId;

      // Guarded on the guest still owning it, so a concurrent claim moves
      // nothing twice.
      const { count } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: { id: pollId, userId: guestId, deleted: false },
          data: { userId, spaceId },
        }),
      );
      if (count === 0) {
        return null;
      }

      yield* txQuery((tx) =>
        Promise.all([
          tx.participant.updateMany({
            where: { pollId, userId: guestId },
            data: { userId },
          }),
          tx.comment.updateMany({
            where: { pollId, userId: guestId },
            data: { userId },
          }),
          tx.pollActivity.updateMany({
            where: { pollId, userId: guestId },
            data: { userId },
          }),
        ]),
      );

      return { adoptedOpenCount: poll.status === "open" ? 1 : 0 };
    }),
  );

  if (!claimed) {
    // Another tab's claim may have landed between the check and the move.
    return yield* ownsPoll;
  }

  // Never rejects: it is reporting only.
  yield* Effect.promise(() =>
    reportAdoptionOverLimit({
      userId,
      spaceId,
      adoptedOpenCount: claimed.adoptedOpenCount,
      source: "claim",
    }),
  );

  return true;
});

/**
 * Creates a poll from the web form: option times arrive as wall times in the
 * poll's entry zone, the creator may be a guest (no space), and a guest's
 * recovery email is kept. The API creates polls through `createPoll`.
 */
export const createPollFromForm = Effect.fn("poll.createPollFromForm")(
  function* ({
    userId,
    isGuest,
    spaceId,
    input,
  }: {
    userId: string;
    isGuest: boolean;
    spaceId: AuthorizedSpaceId | null;
    input: CreatePollInput;
  }) {
    const createdTimes = toCreatedPollTimes({
      options: input.options,
      timeZone: input.timeZone,
      displayTimeZone: input.displayTimeZone,
    });
    if (!createdTimes) {
      return {
        ok: false as const,
        error: { code: "TIME_ZONE_REQUIRED" as const },
      };
    }
    const {
      kind,
      timeZone,
      displayTimeZone,
      options: optionsData,
    } = createdTimes;
    const pollId = nanoid();
    const { title } = input;
    const resultsVisibility = resolveResultsVisibilityInput(input) ?? "always";

    const created = yield* transaction(
      Effect.gen(function* () {
        if (spaceId) {
          yield* lockMembership({ spaceId, userId });
        }
        yield* assertOpenPollCapacity({
          userId,
          spaceId,
        });

        const poll = yield* txQuery((tx) =>
          tx.poll.create({
            include: {
              options: {
                select: {
                  id: true,
                },
              },
            },
            data: {
              id: pollId,
              title,
              timeZone,
              displayTimeZone,
              location: input.location,
              conferencing: input.conferencing,
              description: input.description,
              userId,
              kind,
              options: {
                createMany: {
                  data: optionsData,
                },
              },
              allowTentativeVotes: input.allowTentativeVotes,
              ...toResultsVisibilityColumns(resultsVisibility),
              ...resolvePrivacySettings({
                resultsVisibility,
                hideParticipants: input.hideParticipants,
                disableComments: input.disableComments,
              }),
              requireParticipantEmail: input.requireParticipantEmail,
              recoveryEmail:
                isGuest && input.recoveryEmail
                  ? normalizeEmail(input.recoveryEmail)
                  : null,
              spaceId,
            },
          }),
        );

        yield* recordPollActivities([
          {
            pollId,
            type: "poll_created",
            userId,
            payload: { title },
          },
        ]);

        return { ok: true as const, poll };
      }),
    ).pipe(
      // An outcome rather than a failure: the form explains the limit.
      Effect.catchTag("OpenPollLimitError", ({ usage }) =>
        Effect.succeed({
          ok: false as const,
          error: { code: "OPEN_POLL_LIMIT_REACHED" as const, usage },
        }),
      ),
    );

    if (!created.ok) {
      return created;
    }

    scheduleWebhookDispatch({ pollId });

    return { ...created, kind, displayTimeZone };
  },
);

// Mirrors the auto-close-polls house-keeping task: an option ends at
// start + duration, with all-day options (duration 0) treated as 24h.
const optionEndsAfter =
  (now: number) => (option: { startTime: Date; duration: number }) =>
    option.startTime.getTime() +
      (option.duration === 0 ? 24 * 60 : option.duration) * 60_000 >
    now;

const toOptionSnapshot = (option: {
  id: string;
  startTime: Date;
  duration: number;
}) => ({
  optionId: option.id,
  start: option.startTime.toISOString(),
  duration: option.duration,
});

export type UpdatePollErrorCode =
  | "POLL_SCHEDULED"
  | "TENTATIVE_VOTES_IN_USE"
  | "NO_OPTIONS"
  | "TIME_ZONE_REQUIRED"
  | "TIME_ZONE_LOCKED_BY_VOTES";

// Fails the edit transaction so it rolls back, then returned as a value: each
// is a stale form or a race, not a server fault.
class UpdatePollRejectedError extends Data.TaggedError(
  "UpdatePollRejectedError",
)<{ code: UpdatePollErrorCode }> {}

/**
 * Applies an edit to a poll: its details, settings, time zone and options.
 * Records what changed as activity and reopens an auto-closed poll that gains
 * a future option. Returns null when the poll is gone, and the poll as saved
 * on success.
 *
 * `space` is for callers that proved only the space (API keys). It limits the
 * edit to that space's live polls. `readOptionsToAdd` reads the options to add
 * as instants, given the kind and zone the poll has once it is locked: a
 * concurrent edit can change both. Options it refuses fail the edit with
 * `InvalidPollOptionsError`.
 * Such an edit wasn't made from a form showing the options, so an unknown
 * option to delete fails with `PollOptionNotFoundError`, a new option the
 * poll already has is skipped, and adding past the option limit fails with
 * `TooManyPollOptionsError`. It never changes the poll's kind: deleting the
 * last time slot of a time poll is refused with `NO_OPTIONS`. A display zone
 * the poll can't have fails with `DisplayTimeZoneNotSupportedError`.
 */
export const updatePoll = Effect.fn("poll.updatePoll")(function* ({
  userId,
  input,
  space,
}: {
  /** The actor, or null when it is unknown (API keys are not a person). */
  userId: string | null;
  input: Omit<UpdatePollInput, "description" | "location"> & {
    description?: string | null;
    location?: string | null;
  };
  space?: {
    id: AuthorizedSpaceId;
    readOptionsToAdd?: (poll: {
      kind: "time" | "date";
      timeZone: string | null;
      floating: boolean;
    }) => { ok: true; options: PollOption[] } | { ok: false; message: string };
  };
}) {
  const { pollId, conferencing } = input;

  const result = yield* transaction(
    Effect.gen(function* () {
      // Lock the poll row for the rest of the transaction. Concurrent edits
      // then queue, so each reads the values the previous one committed and
      // records the right previous value. It is also the lock vote writes
      // take, which the tentative vote check below relies on.
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`,
      );

      // Prior persisted values, read before the update so poll_updated is
      // recorded only when a detail or setting actually changes (the edit
      // forms always send some fields, e.g. timeZone on option-only edits).
      const prior = yield* txQuery((tx) =>
        tx.poll.findUnique({
          where: {
            id: pollId,
            ...(space ? { spaceId: space.id, deleted: false } : {}),
          },
          select: {
            title: true,
            location: true,
            conferencing: true,
            description: true,
            timeZone: true,
            displayTimeZone: true,
            floating: true,
            kind: true,
            hideParticipants: true,
            hideScores: true,
            resultsVisibility: true,
            disableComments: true,
            allowTentativeVotes: true,
            requireParticipantEmail: true,
            status: true,
            closedReason: true,
            userId: true,
            spaceId: true,
          },
        }),
      );

      if (!prior) {
        return null;
      }

      // Dropped below when it doesn't fit, which this caller must hear about.
      if (
        space &&
        input.displayTimeZone &&
        (prior.kind === "date" || prior.floating)
      ) {
        return yield* new DisplayTimeZoneNotSupportedError();
      }

      const priorVisibility = getResultsVisibility(prior);
      const nextVisibility = resolveResultsVisibilityInput({
        resultsVisibility: input.resultsVisibility,
        hideScores: input.hideScores,
        current: priorVisibility,
      });
      // Leaving "never" keeps names hidden unless this edit changes that, even
      // when older code stored the flag as false.
      const hideParticipants = resolveHideParticipants({
        resultsVisibility: nextVisibility ?? priorVisibility,
        hideParticipants:
          input.hideParticipants ??
          resolveHideParticipants({
            resultsVisibility: priorVisibility,
            hideParticipants: undefined,
          }),
      });
      // Comments are off when names are hidden. An edit that touches none of
      // these settings leaves an older poll's comments alone.
      const editsPrivacy =
        nextVisibility !== undefined ||
        input.hideParticipants !== undefined ||
        input.disableComments !== undefined;
      const disableComments =
        editsPrivacy && (hideParticipants ?? prior.hideParticipants)
          ? true
          : input.disableComments;

      const entryTimeZone = resolveEditEntryTimeZone({
        priorTimeZone: prior.timeZone,
        inputTimeZone: input.timeZone,
      });

      const formOptions =
        input.optionsToAdd?.map((optionValue) => {
          const [start, end] = optionValue.split("/");

          if (end) {
            return {
              startTime: wallTimeToInstant(start, entryTimeZone ?? "UTC"),
              duration: wallTimeDiffInMinutes(start, end),
              pollId,
            };
          } else {
            return {
              startTime: wallTimeToInstant(start, "UTC"),
              duration: 0,
              pollId,
            };
          }
        }) ?? [];

      let newOptions = formOptions;
      if (space?.readOptionsToAdd) {
        const read = space.readOptionsToAdd(prior);
        if (!read.ok) {
          return yield* new InvalidPollOptionsError({ message: read.message });
        }
        const kept = yield* txQuery((tx) =>
          tx.option.findMany({
            where: { pollId, id: { notIn: input.optionsToDelete ?? [] } },
            select: { startTime: true, duration: true },
          }),
        );
        // The kept options come first, so what follows them is new.
        const added = dedupeTimeSlots([...kept, ...read.options]).slice(
          dedupeTimeSlots(kept).length,
        );
        if (kept.length + added.length > MAX_POLL_OPTIONS) {
          return yield* new TooManyPollOptionsError();
        }
        newOptions = [
          ...formOptions,
          ...added.map(({ startTime, duration }) => ({
            startTime,
            duration,
            pollId,
          })),
        ];
      }

      // Turning the tentative option off would strand votes already cast as
      // "if need be": they stay valid and visible, but their owner could no
      // longer re-save that response, since the vote type is then rejected.
      // Locked only in that direction and only when such votes exist, so a
      // poll whose responses are all yes/no can still be switched, and an
      // organizer who turned it off can always turn it back on.
      if (input.allowTentativeVotes === false && prior.allowTentativeVotes) {
        // The row lock taken above makes a tentative vote committing
        // concurrently either land before this count sees it or wait and
        // then fail its own check.
        const tentativeVoteCount = yield* txQuery((tx) =>
          tx.vote.count({
            where: { pollId, type: "ifNeedBe" },
          }),
        );

        if (tentativeVoteCount > 0) {
          return yield* new UpdatePollRejectedError({
            code: "TENTATIVE_VOTES_IN_USE",
          });
        }
      }

      // Reopen an auto-closed poll when new future dates are added. Manually
      // closed polls stay closed — that was the organizer's decision. The
      // transition is conditional so concurrent modifies can't both record
      // a poll_reopened event. An organizer at the active poll limit keeps
      // the edit but not the reopen; reopening by hand explains the limit.
      let reopened = false;
      // Read here, under the poll lock: an option that ends while the edit
      // waits for the lock must not reopen the poll.
      const now = yield* Clock.currentTimeMillis;
      if (
        newOptions.some(optionEndsAfter(now)) &&
        prior.status === "closed" &&
        prior.closedReason === "auto" &&
        (!prior.userId ||
          (yield* checkOpenPollCapacity({
            userId: prior.userId,
            spaceId: prior.spaceId,
          })).ok)
      ) {
        const { count } = yield* txQuery((tx) =>
          tx.poll.updateMany({
            where: { id: pollId, status: "closed", closedReason: "auto" },
            data: { status: "open", closedReason: null },
          }),
        );
        reopened = count === 1;
      }

      // Snapshot before the delete: option_deleted events carry the dates
      // they removed, since the rows are gone once the activity renders.
      const deletedOptions =
        input.optionsToDelete && input.optionsToDelete.length > 0
          ? yield* txQuery((tx) =>
              tx.option.findMany({
                where: {
                  pollId,
                  id: {
                    in: input.optionsToDelete,
                  },
                },
                select: { id: true, startTime: true, duration: true },
              }),
            )
          : [];

      if (
        space &&
        deletedOptions.length < new Set(input.optionsToDelete).size
      ) {
        return yield* new PollOptionNotFoundError();
      }

      if (deletedOptions.length > 0) {
        yield* txQuery((tx) =>
          tx.option.deleteMany({
            where: {
              pollId,
              id: {
                in: deletedOptions.map((option) => option.id),
              },
            },
          }),
        );
      }

      const addedOptions =
        newOptions.length > 0
          ? yield* txQuery((tx) =>
              tx.option.createManyAndReturn({
                data: newOptions,
                select: { id: true, startTime: true, duration: true },
              }),
            )
          : [];

      const remainingOptions = yield* txQuery((tx) =>
        tx.option.count({ where: { pollId } }),
      );
      if (remainingOptions === 0) {
        return yield* new UpdatePollRejectedError({ code: "NO_OPTIONS" });
      }

      const maxDuration = yield* txQuery((tx) =>
        tx.option.aggregate({
          where: { pollId },
          _max: { duration: true },
        }),
      );
      const optionsKind =
        (maxDuration._max.duration ?? 0) > 0 ? "time" : "date";
      // A legacy time poll can also hold all-day options, which would turn it
      // into a date poll once its last time slot is gone.
      if (
        space &&
        deletedOptions.length > 0 &&
        prior.kind === "time" &&
        optionsKind === "date"
      ) {
        return yield* new UpdatePollRejectedError({ code: "NO_OPTIONS" });
      }
      const kind = space ? prior.kind : optionsKind;

      const zones = resolveEditedPollZones({
        kind,
        prior,
        input: {
          timeZone: input.timeZone,
          displayTimeZone: input.displayTimeZone,
        },
      });
      if (!zones) {
        return yield* new UpdatePollRejectedError({
          code: "TIME_ZONE_REQUIRED",
        });
      }
      if (zones.endsFloating) {
        // Counted after the option edits above, so only votes that would
        // move to another instant block it. The row lock keeps a vote from
        // committing in between.
        const voteCount = yield* txQuery((tx) =>
          tx.vote.count({ where: { pollId } }),
        );
        if (voteCount > 0) {
          return yield* new UpdatePollRejectedError({
            code: "TIME_ZONE_LOCKED_BY_VOTES",
          });
        }
      }
      const nextTimeZone = zones.timeZone;

      if (kind === "date") {
        const dateOptions = yield* txQuery((tx) =>
          tx.option.findMany({
            where: { pollId },
            select: { id: true, startTime: true, duration: true },
          }),
        );
        for (const fix of getLegacyDateOptionFixes(
          dateOptions,
          prior.timeZone,
        )) {
          yield* txQuery((tx) =>
            tx.option.update({
              where: { id: fix.id },
              data: { startTime: fix.startTime },
            }),
          );
        }
      }

      // Conditional on status so a booking that lands after the caller's
      // check rolls this edit back instead of it silently missing the event.
      const { count: updated } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: {
            id: pollId,
            status: { not: "scheduled" },
          },
          data: {
            title: input.title,
            location: input.location,
            conferencing: conferencing === null ? Prisma.DbNull : conferencing,
            description: input.description,
            timeZone: zones.timeZone,
            displayTimeZone: zones.displayTimeZone,
            floating: zones.floating,
            ...(nextVisibility
              ? toResultsVisibilityColumns(nextVisibility)
              : {}),
            hideParticipants,
            disableComments,
            allowTentativeVotes: input.allowTentativeVotes,
            requireParticipantEmail: input.requireParticipantEmail,
            kind,
          },
        }),
      );

      if (updated === 0) {
        return yield* new UpdatePollRejectedError({ code: "POLL_SCHEDULED" });
      }

      const changes = getPollChanges({
        prior: {
          title: prior.title,
          description: prior.description,
          location: prior.location,
          conferencing: parsePollConferencing(prior.conferencing, {
            pollId,
          }),
          timeZone: zones.activity.from,
          hideParticipants: prior.hideParticipants,
          resultsVisibility: priorVisibility,
          disableComments: prior.disableComments,
          allowTentativeVotes: prior.allowTentativeVotes,
          requireParticipantEmail: prior.requireParticipantEmail,
        },
        next: {
          title: input.title,
          description: input.description,
          location: input.location,
          conferencing,
          timeZone: zones.activity.to,
          hideParticipants,
          resultsVisibility: nextVisibility,
          disableComments,
          allowTentativeVotes: input.allowTentativeVotes,
          requireParticipantEmail: input.requireParticipantEmail,
        },
      });

      // Taken from this edit: once it commits, a concurrent one can change
      // the setting before any later read.
      const savedRequireEmail = changes.some(
        (change) => change.field === "requireParticipantEmail",
      )
        ? input.requireParticipantEmail
        : undefined;

      yield* recordPollActivities([
        ...(deletedOptions.length > 0
          ? [
              {
                pollId,
                type: "options_deleted" as const,
                userId,
                payload: {
                  options: deletedOptions.map(toOptionSnapshot),
                  timeZone: prior.timeZone,
                },
              },
            ]
          : []),
        ...(addedOptions.length > 0
          ? [
              {
                pollId,
                type: "options_added" as const,
                userId,
                payload: {
                  options: addedOptions.map(toOptionSnapshot),
                  timeZone: nextTimeZone,
                },
              },
            ]
          : []),
        ...(changes.length > 0
          ? [
              {
                pollId,
                type: "poll_updated" as const,
                userId,
                payload: { changes },
              },
            ]
          : []),
        ...(reopened
          ? [
              {
                pollId,
                type: "poll_reopened" as const,
                userId,
                payload: {},
              },
            ]
          : []),
      ]);

      return { ok: true as const, savedRequireEmail };
    }),
  ).pipe(
    Effect.catchTag("UpdatePollRejectedError", ({ code }) =>
      Effect.succeed({ ok: false as const, error: { code } }),
    ),
  );

  if (!result) {
    return null;
  }

  if (!result.ok) {
    return result;
  }

  scheduleWebhookDispatch({ pollId });

  const poll = yield* query((db) =>
    db.poll.findUnique({
      where: { id: pollId },
      select: {
        title: true,
        status: true,
        kind: true,
        createdAt: true,
        location: true,
        description: true,
        disableComments: true,
        allowTentativeVotes: true,
        requireParticipantEmail: true,
        hideParticipants: true,
        hideScores: true,
        resultsVisibility: true,
        timeZone: true,
        muted: true,
        space: { select: { tier: true } },
        _count: {
          select: {
            participants: true,
            comments: true,
            options: true,
          },
        },
      },
    }),
  );

  if (!poll) {
    return null;
  }

  return {
    ok: true as const,
    poll,
    savedRequireEmail: result.savedRequireEmail,
  };
});

/** The person creating or editing a poll, as both write paths know them. */
type PollAuthor = {
  id: string;
  isGuest: boolean;
  email: string;
  locale?: string | null;
};

const pollCreationLimit = createRateLimitGuard(20, "1 h");
const guestPollCreationIpLimit = createRateLimitGuard(20, "1 d");
const pollUpdateLimit = createRateLimitGuard(10, "1 m");

/**
 * Runs a rate limit guard. Its refusal is `PollRateLimitedError`; anything
 * else (Redis down) is a defect carrying the guard's error.
 */
function guard(check: () => Promise<void>) {
  return Effect.tryPromise({ try: check, catch: (cause) => cause }).pipe(
    Effect.catch((cause) =>
      cause instanceof AppError && cause.code === "TOO_MANY_REQUESTS"
        ? Effect.fail(new PollRateLimitedError())
        : Effect.die(cause),
    ),
  );
}

/**
 * Refuses poll creation past 20 an hour per user and, for guests, 20 a day
 * per address: a guest's id is a cookie, so the hourly per-user limit resets
 * with a cleared cookie. Only about 700 guests create 4 or more polls in a
 * month, so the daily cap touches nobody real and leaves room for offices
 * and campuses where many guests share one address. An unknown address is
 * not limited, so unrelated visitors never share one bucket.
 */
export const limitPollCreation = Effect.fn("poll.limitPollCreation")(
  function* ({
    userId,
    isGuest,
    ip,
    event,
  }: {
    userId: string;
    isGuest: boolean;
    ip?: string;
    event?: WideEvent;
  }) {
    yield* guard(() => pollCreationLimit(`create_poll:${userId}`, event));
    if (isGuest && ip) {
      yield* guard(() =>
        guestPollCreationIpLimit(`create_poll:guest_ip:${ip}`, event),
      );
    }
  },
);

/** Refuses poll edits past 10 a minute per user. */
export const limitPollUpdate = Effect.fn("poll.limitPollUpdate")(function* ({
  userId,
  event,
}: {
  userId: string;
  event?: WideEvent;
}) {
  yield* guard(() => pollUpdateLimit(`update_poll:${userId}`, event));
});

/**
 * Creates a poll for a user who may create one in `spaceId` (null for a
 * guest): moderation, the conferencing check, the write and analytics.
 * Expected refusals come back as values; a stale conferencing choice fails
 * with `ConferencingNotConnectedError`. Authorization, resolving the space
 * and sending `sendPollCreatedEmail` are the caller's.
 */
export const createPollAsUser = Effect.fn("poll.createPollAsUser")(function* ({
  user,
  spaceId,
  input,
}: {
  user: PollAuthor;
  spaceId: AuthorizedSpaceId | null;
  input: CreatePollInput;
}) {
  const moderation = yield* moderateContent({
    userId: user.id,
    userEmail: user.email,
    content: {
      Title: input.title,
      Description: input.description || "",
      Location: input.location || "",
      // The pasted URL goes in with its label so a benign label cannot
      // hide a scam destination from moderation. Only the origin and
      // path: a Zoom join link carries the meeting password in its query.
      Conferencing:
        input.conferencing?.provider === "custom"
          ? `${input.conferencing.label} ${moderatedLinkText(input.conferencing.uri)}`
          : "",
    },
  });

  if (moderation.verdict !== "safe") {
    track(user, {
      event: "flagged_content",
      properties: {
        action: "create_poll",
        verdict: moderation.verdict,
        reason: moderation.reason,
      },
    });
  }

  if (moderation.verdict === "flagged") {
    return {
      ok: false as const,
      error: { code: "INAPPROPRIATE_CONTENT" as const },
    };
  }

  const location = input.location || undefined;
  const description = input.description || undefined;

  // The form blocks this client-side; the check here covers a stale form
  // after the account was disconnected in another tab. Guests can never
  // hold a connection, so they fail the same way. A pasted link needs
  // no account.
  const conferencing = input.conferencing;
  if (conferencing && conferencing.provider !== "custom") {
    const connected = user.isGuest
      ? []
      : yield* fromPrisma(() => getConnectedConferencingProviders(user.id));
    if (!connected.includes(conferencing.provider)) {
      return yield* new ConferencingNotConnectedError();
    }
  }

  const result = yield* createPollFromForm({
    userId: user.id,
    isGuest: user.isGuest,
    spaceId,
    input: { ...input, location, description },
  });

  if (!result.ok) {
    return result;
  }

  const { poll, kind, displayTimeZone } = result;

  identifyGroup({
    groupType: "poll",
    groupKey: poll.id,
    properties: {
      name: poll.title,
      status: poll.status,
      created_at: poll.createdAt,
      comment_count: 0,
      option_count: poll.options.length,
      has_location: !!location,
      has_description: !!description,
      timezone: input.timeZone,
      muted: poll.muted,
      kind,
    },
  });

  track(user, {
    event: "poll_create",
    properties: {
      title: poll.title,
      kind,
      source: "web",
      // A property as well as the group: guest events are personless and
      // PostHog drops their group associations.
      pollId: poll.id,
      optionCount: poll.options.length,
      hasLocation: !!location,
      hasConferencing: !!conferencing,
      conferencingProvider: conferencing?.provider ?? null,
      hasDescription: !!description,
      timezone: input.timeZone,
      displayTimeZone,
      disableComments: poll.disableComments,
      allowTentativeVotes: poll.allowTentativeVotes,
      hideParticipants: poll.hideParticipants,
      hideScores: poll.hideScores,
      resultsVisibility: getResultsVisibility(poll),
      requireParticipantEmail: poll.requireParticipantEmail,
      isGuest: user.isGuest,
      hasRecoveryEmail: !!poll.recoveryEmail,
    },
    groups: {
      poll: poll.id,
      ...(poll.spaceId ? { space: poll.spaceId } : {}),
    },
  });

  return { ok: true as const, data: { id: poll.id }, title: poll.title };
});

/**
 * Applies an edit for a user the caller has checked holds admin access to
 * the poll: the scheduled and conferencing checks, moderation, the write and
 * analytics. Expected refusals come back as values; a poll that is gone
 * fails with `PollNotFoundError` and a stale conferencing choice with
 * `ConferencingNotConnectedError`.
 */
export const updatePollAsUser = Effect.fn("poll.updatePollAsUser")(function* ({
  user,
  input,
}: {
  user: PollAuthor;
  input: UpdatePollInput;
}) {
  const { pollId } = input;

  const current = yield* fromPrisma(() =>
    getPollEditState({ pollId, userId: user.id }),
  );

  if (!current) {
    return yield* new PollNotFoundError();
  }

  // The booked event holds its own copy of the poll's details, so an edit
  // after booking would never reach it.
  if (current.status === "scheduled") {
    return {
      ok: false as const,
      error: { code: "POLL_SCHEDULED" as const },
    };
  }

  // The meeting is minted from the owner's account at booking, whoever
  // edits. Checked only when the provider changes, so an unrelated edit
  // still saves after the owner disconnects.
  const conferencing = input.conferencing;
  const priorConferencing = parsePollConferencing(current.conferencing, {
    pollId,
  });
  if (
    conferencing &&
    conferencing.provider !== "custom" &&
    conferencing.provider !== priorConferencing?.provider
  ) {
    const ownerId = current.userId;
    const connected = ownerId
      ? yield* fromPrisma(() => getConnectedConferencingProviders(ownerId))
      : [];
    if (!connected.includes(conferencing.provider)) {
      return yield* new ConferencingNotConnectedError();
    }
  }

  const moderation = yield* moderateContent({
    userId: user.id,
    userEmail: user.email,
    content: {
      Title: input.title || "",
      Description: input.description || "",
      Location: input.location || "",
      Conferencing:
        conferencing?.provider === "custom"
          ? `${conferencing.label} ${moderatedLinkText(conferencing.uri)}`
          : "",
    },
  });

  if (moderation.verdict !== "safe") {
    track(user, {
      event: "flagged_content",
      properties: {
        action: "update_poll",
        verdict: moderation.verdict,
        reason: moderation.reason,
      },
    });
  }

  if (moderation.verdict === "flagged") {
    return {
      ok: false as const,
      error: { code: "INAPPROPRIATE_CONTENT" as const },
    };
  }

  const result = yield* updatePoll({ userId: user.id, input }).pipe(
    // Only an edit scoped to a space fails with these.
    Effect.catchTags({
      PollOptionNotFoundError: Effect.die,
      InvalidPollOptionsError: Effect.die,
      DisplayTimeZoneNotSupportedError: Effect.die,
      TooManyPollOptionsError: Effect.die,
    }),
  );

  if (!result) {
    return yield* new PollNotFoundError();
  }

  if (!result.ok) {
    return result;
  }

  const { poll: updatedPoll, savedRequireEmail } = result;

  identifyGroup({
    groupType: "poll",
    groupKey: pollId,
    properties: {
      name: updatedPoll.title,
      status: updatedPoll.status,
      kind: updatedPoll.kind,
      created_at: updatedPoll.createdAt,
      comment_count: updatedPoll._count.comments,
      option_count: updatedPoll._count.options,
      has_location: !!updatedPoll.location,
      has_description: !!updatedPoll.description,
      timezone: updatedPoll.timeZone,
      muted: updatedPoll.muted,
    },
  });

  // Track specific poll update events based on what was changed
  const hasDetailsUpdate =
    input.title !== undefined ||
    input.location !== undefined ||
    input.description !== undefined;
  const hasOptionsUpdate =
    (input.optionsToDelete && input.optionsToDelete.length > 0) ||
    (input.optionsToAdd && input.optionsToAdd.length > 0);
  const hasSettingsUpdate =
    input.timeZone !== undefined ||
    input.displayTimeZone !== undefined ||
    input.hideParticipants !== undefined ||
    input.disableComments !== undefined ||
    input.allowTentativeVotes !== undefined ||
    input.hideScores !== undefined ||
    input.resultsVisibility !== undefined ||
    input.requireParticipantEmail !== undefined;

  if (hasDetailsUpdate) {
    track(user, {
      event: "poll_update_details",
      properties: {
        title: updatedPoll.title,
        has_location: !!updatedPoll.location,
        has_description: !!updatedPoll.description,
        is_guest: user.isGuest,
      },
      groups: {
        poll: pollId,
      },
    });
  }

  if (hasOptionsUpdate) {
    track(user, {
      event: "poll_update_options",
      properties: {
        option_count: updatedPoll._count.options,
      },
      groups: {
        poll: pollId,
      },
    });
  }

  if (hasSettingsUpdate) {
    track(user, {
      event: "poll_update_settings",
      properties: {
        disable_comments: !!updatedPoll.disableComments,
        allow_tentative_votes: !!updatedPoll.allowTentativeVotes,
        hide_participants: !!updatedPoll.hideParticipants,
        hide_scores: !!updatedPoll.hideScores,
        results_visibility: getResultsVisibility(updatedPoll),
        require_participant_email: !!updatedPoll.requireParticipantEmail,
      },
      groups: {
        poll: pollId,
      },
    });
  }

  if (savedRequireEmail !== undefined) {
    track(user, {
      event: "poll_settings:require_email_change",
      properties: {
        poll_id: pollId,
        value: savedRequireEmail,
        tier: updatedPoll.space?.tier,
      },
      groups: {
        poll: pollId,
      },
    });
  }

  return { ok: true as const };
});

/**
 * Tells a registered creator their poll is ready, at the address the account
 * has when it sends. Does nothing when the account is gone.
 */
export const sendPollCreatedEmail = Effect.fn("poll.sendPollCreatedEmail")(
  function* ({
    userId,
    locale,
    pollId,
    title,
  }: {
    userId: string;
    locale?: string | null;
    pollId: string;
    title: string;
  }) {
    const creator = yield* query((db) =>
      db.user.findUnique({
        select: { email: true, name: true },
        where: { id: userId },
      }),
    );

    if (!creator) {
      return;
    }

    const branding = yield* fromPromise(() => getInstanceBranding());

    yield* fromPromise(() =>
      sendNewPollEmail({
        to: creator.email,
        locale: locale ?? undefined,
        branding,
        props: {
          title,
          name: creator.name,
          adminLink: absoluteUrl(`/polls/${pollId}`),
          participantLink: shareUrl(`/invite/${pollId}`),
        },
      }),
    );
  },
);

const lifecycleLogger = createLogger("poll/mutations");

/**
 * Makes a member the organizer of a poll, whether or not it has one now, and
 * the host of its event when the two have the same owner. Fails with
 * `PollOwnerChangedError` when the poll is no longer `fromUserId`'s, and with
 * `NotSpaceMemberError` when the member can't take it.
 */
export const assignPoll = Effect.fn("poll.assignPoll")(function* ({
  pollId,
  spaceId,
  fromUserId,
  toUserId,
  actorId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
  /** Null for a poll nobody is assigned to. */
  fromUserId: string | null;
  toUserId: string;
  actorId: string;
}) {
  const eventId = yield* transaction(
    Effect.gen(function* () {
      const assignee = yield* lockAssignee({ spaceId, userId: toUserId });
      const previous = fromUserId
        ? yield* txQuery((tx) =>
            tx.user.findUnique({
              where: { id: fromUserId },
              select: { id: true, name: true },
            }),
          )
        : null;

      const { count } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: { id: pollId, spaceId, userId: fromUserId, deleted: false },
          data: { userId: toUserId },
        }),
      );
      if (count === 0) {
        return yield* new PollOwnerChangedError();
      }

      const { scheduledEventId } = yield* txQuery((tx) =>
        tx.poll.findUniqueOrThrow({
          where: { id: pollId },
          select: { scheduledEventId: true },
        }),
      );
      if (scheduledEventId) {
        yield* txQuery((tx) =>
          tx.scheduledEvent.updateMany({
            where: { id: scheduledEventId, spaceId, userId: fromUserId },
            data: { userId: toUserId },
          }),
        );
      }

      yield* recordPollActivities([
        {
          pollId,
          type: "poll_organizer_changed",
          userId: actorId,
          payload: {
            ...(previous && { from: previous }),
            to: assignee,
            reason: "assigned",
          },
        },
      ]);

      return scheduledEventId;
    }),
  );

  if (eventId) {
    yield* Effect.sync(() => updateTag(scheduledEventTag(eventId)));
  }
});

/**
 * Closes a poll from its admin page. The caller proves admin access to the
 * poll; `userId` is the member or guest closing it.
 */
export const closeManagedPoll = Effect.fn("poll.closeManagedPoll")(function* ({
  pollId,
  userId,
}: {
  pollId: string;
  userId: string;
}) {
  const closed = yield* transaction(
    Effect.gen(function* () {
      // Conditional transition, matching closePoll: an already-closed poll
      // keeps its closedReason (so an auto-close stays "auto"), and only the
      // call that actually flips the status appends a lifecycle event —
      // repeated or concurrent calls can't record a close that didn't happen.
      // A scheduled poll is final; closing it would let reopen delete the
      // booked event.
      const { count } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: {
            id: pollId,
            status: { notIn: ["closed", "scheduled"] },
          },
          data: {
            status: "closed",
            closedReason: "manual",
          },
        }),
      );

      if (count === 0) {
        return false;
      }

      yield* recordPollActivities([
        {
          pollId,
          type: "poll_closed",
          userId,
          payload: { reason: "manual" },
        },
      ]);

      return true;
    }),
  );

  if (closed) {
    scheduleWebhookDispatch({ pollId });
  }
});

/**
 * Reopens a closed or scheduled poll. A scheduled poll's event is canceled
 * and its attendees are emailed. The caller proves admin access to the poll;
 * `user` is the member reopening it.
 * `eventId` is the event the member saw, left out for a closed poll: another
 * admin may have booked or reopened the poll since.
 */
export const reopenPoll = Effect.fn("poll.reopenPoll")(function* ({
  pollId,
  eventId,
  user,
}: {
  pollId: string;
  eventId?: string | null;
  user: { id: string; name: string; email: string };
}) {
  const { refusal, reopened, canceledEventId, organizer } = yield* transaction(
    Effect.gen(function* () {
      // Row lock before the capacity check's advisory lock, the order
      // modify takes them in, so the two can't deadlock.
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`,
      );

      // The slot belongs to the poll's organizer, who may not be the
      // member reopening it.
      const target = yield* txQuery((tx) =>
        tx.poll.findUnique({
          where: { id: pollId },
          select: {
            status: true,
            userId: true,
            spaceId: true,
            scheduledEventId: true,
            user: { select: { name: true, email: true } },
            space: {
              select: { owner: { select: { name: true, email: true } } },
            },
          },
        }),
      );

      const isScheduled = target?.status === "scheduled";
      if (
        eventId === undefined
          ? isScheduled
          : !isScheduled || target.scheduledEventId !== eventId
      ) {
        return yield* new PollChangedError();
      }

      if (target?.userId && target.status !== "open") {
        const capacity = yield* checkOpenPollCapacity({
          userId: target.userId,
          spaceId: target.spaceId,
        });
        if (!capacity.ok) {
          return {
            refusal: capacity.usage,
            reopened: false,
            canceledEventId: null,
            organizer: null,
          };
        }
      }

      // Conditional transition: only the call that actually flips the
      // status appends a lifecycle event, so repeated or concurrent calls
      // can't record a reopen that didn't happen.
      const { count } = yield* txQuery((tx) =>
        tx.poll.updateMany({
          where: {
            id: pollId,
            status: { not: "open" },
          },
          data: {
            status: "open",
            closedReason: null,
            scheduledEventId: null,
          },
        }),
      );

      if (count === 0) {
        return {
          refusal: null,
          reopened: false,
          canceledEventId: null,
          organizer: null,
        };
      }

      // The event is canceled, not deleted: attendees may already hold it
      // in their calendars, and a cancellation is what removes it there.
      let canceledEventId: string | null = null;
      const scheduledEventId = target?.scheduledEventId;
      if (scheduledEventId) {
        const canceled = yield* txQuery((tx) =>
          tx.scheduledEvent.updateMany({
            where: {
              id: scheduledEventId,
              status: { not: "canceled" },
            },
            data: { status: "canceled", sequence: { increment: 1 } },
          }),
        );
        if (canceled.count > 0) {
          canceledEventId = scheduledEventId;
          yield* requestCalendarEntryRemoval({
            scheduledEventIds: [scheduledEventId],
          });
        }
      }

      yield* recordPollActivities([
        {
          pollId,
          type: "poll_reopened",
          userId: user.id,
          payload: {},
        },
      ]);
      // Calendars only honor a cancellation from the organizer the booking
      // invite named: the poll's owner, or the space's when nobody is
      // assigned to the poll.
      return {
        refusal: null,
        reopened: true,
        canceledEventId,
        organizer: target?.user ?? target?.space?.owner ?? null,
      };
    }),
  );

  if (reopened) {
    scheduleWebhookDispatch({ pollId });
  }

  if (canceledEventId) {
    yield* removeCalendarEntryAfterCancel({
      scheduledEventId: canceledEventId,
    });
  }

  // The reopen has committed, so a failed send is reported, not thrown.
  let notificationsFailed = false;
  if (canceledEventId) {
    notificationsFailed = yield* sendScheduledEventCanceledEmails({
      eventId: canceledEventId,
      organizer: organizer ?? { name: user.name, email: user.email },
    }).pipe(
      Effect.as(false),
      // Every failure, defects included, as the Promise try/catch did.
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          lifecycleLogger.error(
            { error: Cause.squash(cause), pollId, eventId: canceledEventId },
            "Cancellation emails failed after reopening a scheduled poll",
          );
          return true;
        }),
      ),
    );
  }

  if (refusal) {
    return {
      ok: false as const,
      error: { code: "OPEN_POLL_LIMIT_REACHED" as const, usage: refusal },
    };
  }

  return { ok: true as const, canceledEventId, notificationsFailed };
});

/**
 * Copies a poll's settings and options into a new open poll owned by
 * `userId`, in the same space. A Pro feature of the poll's space; a poll
 * outside any space falls back to `activeSpaceTier`, the tier its admin page
 * shows. The caller proves admin access to the source poll.
 */
export const duplicatePoll = Effect.fn("poll.duplicatePoll")(function* ({
  pollId,
  title,
  userId,
  activeSpaceTier,
}: {
  pollId: string;
  title: string;
  userId: string;
  activeSpaceTier: SpaceTier;
}) {
  const poll = yield* query((db) =>
    db.poll.findUnique({
      where: {
        id: pollId,
      },
      select: {
        location: true,
        description: true,
        timeZone: true,
        displayTimeZone: true,
        floating: true,
        hideParticipants: true,
        hideScores: true,
        resultsVisibility: true,
        requireParticipantEmail: true,
        disableComments: true,
        allowTentativeVotes: true,
        spaceId: true,
        space: { select: { tier: true } },
        kind: true,
        options: {
          select: {
            startTime: true,
            duration: true,
          },
        },
      },
    }),
  );

  if (!poll) {
    return { ok: false as const, error: { code: "NOT_FOUND" as const } };
  }

  // A poll's paid features follow the poll's space, which is not always the
  // active one: the admin page authorizes against the poll's space, so a
  // member of several spaces can manage a poll outside the space they have
  // selected.
  const tier = poll.space ? resolveSpaceTier(poll.space.tier) : activeSpaceTier;
  if (tier !== "pro") {
    return { ok: false as const, error: { code: "PAYMENT_REQUIRED" as const } };
  }

  const resultsVisibility = getResultsVisibility(poll);

  const result = yield* transaction(
    Effect.gen(function* () {
      if (poll.spaceId) {
        yield* lockMembership({ spaceId: poll.spaceId, userId });
      }
      const capacity = yield* checkOpenPollCapacity({
        userId,
        spaceId: poll.spaceId,
      });
      if (!capacity.ok) {
        return capacity;
      }

      const newPoll = yield* txQuery((tx) =>
        tx.poll.create({
          select: {
            id: true,
          },
          data: {
            id: nanoid(),
            title,
            userId,
            timeZone: poll.timeZone,
            displayTimeZone: poll.displayTimeZone,
            floating: poll.floating,
            location: poll.location,
            spaceId: poll.spaceId,
            requireParticipantEmail: poll.requireParticipantEmail,
            description: poll.description,
            ...toResultsVisibilityColumns(resultsVisibility),
            ...resolvePrivacySettings({
              resultsVisibility,
              hideParticipants: poll.hideParticipants,
              disableComments: poll.disableComments,
            }),
            allowTentativeVotes: poll.allowTentativeVotes,
            kind: poll.kind,
            options: {
              create: poll.options,
            },
          },
        }),
      );

      yield* recordPollActivities([
        {
          pollId: newPoll.id,
          type: "poll_created",
          userId,
          payload: { title },
        },
      ]);

      return { ok: true as const, newPoll };
    }),
  );

  if (!result.ok) {
    return {
      ok: false as const,
      error: {
        code: "OPEN_POLL_LIMIT_REACHED" as const,
        usage: result.usage,
      },
    };
  }

  scheduleWebhookDispatch({ pollId: result.newPoll.id });

  return { ok: true as const, data: result.newPoll };
});
