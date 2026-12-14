import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { nanoid } from "@rallly/utils/nanoid";
import { revalidatePath } from "next/cache";
import { recordPollActivities } from "@/features/activity/mutations";
import { resolveSpaceTier } from "@/features/billing/utils";
import { parsePollConferencing } from "@/features/conferencing/data";
import type { PollConferencing } from "@/features/conferencing/schema";
import {
  assertOpenPollCapacity,
  checkOpenPollCapacity,
  countAdoptableOpenPolls,
  reportAdoptionOverLimit,
} from "@/features/poll/limit/mutations";
import { sendScheduledEventCanceledEmails } from "@/features/scheduled-event/mutations";
import type { SpaceTier } from "@/features/space/schema";
import type {
  AuthorizedSpaceId,
  SpaceContentScope,
} from "@/features/space/types";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { pollsWhere } from "./data";
import type { DeletePollsInput } from "./schema";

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
  hideScores?: boolean;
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

export const createPoll = async ({
  userId,
  title,
  description,
  location,
  conferencing,
  timeZone,
  displayTimeZone = null,
  requireParticipantEmail,
  hideParticipants,
  hideScores,
  disableComments,
  allowTentativeVotes,
  options,
  spaceId,
}: CreatePollParams) => {
  const kind = options.some((o) => o.duration > 0) ? "time" : "date";

  const poll = await prisma.$transaction(async (tx) => {
    await assertOpenPollCapacity(tx, { userId, spaceId });

    const poll = await tx.poll.create({
      data: {
        id: nanoid(),
        title,
        description,
        location,
        conferencing,
        // Options arrive as instants, so a poll created here is never
        // floating. Times sent with offsets were normalized to UTC, which is
        // then the zone they were entered in.
        timeZone: kind === "time" ? (timeZone ?? "UTC") : timeZone,
        displayTimeZone: kind === "time" ? displayTimeZone : null,
        floating: false,
        requireParticipantEmail,
        hideParticipants,
        hideScores,
        disableComments,
        allowTentativeVotes,
        userId,
        spaceId,
        kind,
        options: { createMany: { data: options } },
      },
      select: pollResponseSelect,
    });

    await recordPollActivities(tx, [
      {
        pollId: poll.id,
        type: "poll_created",
        userId,
        payload: { title },
      },
    ]);
    scheduleWebhookDispatch({ pollId: poll.id });

    return poll;
  });

  return toPollResponse(poll);
};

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
export const closePoll = async ({
  pollId,
  spaceId,
  userId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
  userId?: string;
}) => {
  return prisma.$transaction(async (tx) => {
    // The lock scheduling takes, so a booking that commits while this runs
    // is seen below instead of being overwritten with "closed".
    await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;

    const poll = await tx.poll.findFirst({
      where: {
        id: pollId,
        spaceId,
        deletedAt: null,
      },
      select: pollResponseSelect,
    });

    if (!poll) {
      return null;
    }

    if (poll.status === "closed" || poll.status === "scheduled") {
      return toPollResponse(poll);
    }

    const closedPoll = await tx.poll.update({
      where: { id: pollId },
      data: { status: "closed", closedReason: "manual" },
      select: pollResponseSelect,
    });

    await recordPollActivities(tx, [
      {
        pollId,
        type: "poll_closed",
        userId: userId ?? null,
        payload: { reason: "manual" },
      },
    ]);
    scheduleWebhookDispatch({ pollId: pollId });

    return toPollResponse(closedPoll);
  });
};

/**
 * Muting is a per-owner notification preference, so the scope is the owner's
 * userId rather than a space.
 */
export const setPollMuted = async ({
  pollId,
  userId,
  muted,
}: {
  pollId: string;
  userId: string;
  muted: boolean;
}) => {
  const { count } = await prisma.poll.updateMany({
    where: {
      id: pollId,
      userId,
      deletedAt: null,
    },
    data: { muted },
  });

  if (count === 0) {
    return { ok: false as const, reason: "notFound" as const };
  }

  return { ok: true as const };
};

export const deletePoll = async ({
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
}) => {
  return prisma.$transaction(async (tx) => {
    // Conditional so two concurrent deletes record one transition, not two.
    const { count } = await tx.poll.updateMany({
      where: { id: pollId, deletedAt: null, ...(spaceId ? { spaceId } : {}) },
      data: { deleted: true, deletedAt: new Date() },
    });

    if (count === 0) {
      return null;
    }

    await recordPollActivities(tx, [
      { pollId, type: "poll_deleted", userId, payload: {} },
    ]);
    scheduleWebhookDispatch({ pollId: pollId });

    return { id: pollId };
  });
};

class MoreThanConfirmedError extends Error {
  constructor(readonly count: number) {
    super("More polls match than were confirmed");
  }
}

/**
 * Deletes ticked polls, or everything matching the list's filters. The scope
 * is what the actor can manage, so neither mode reaches a poll they can't.
 * The cutoff compares clocks of different servers, so it can let a late poll
 * through: deleting more than was confirmed rolls back and returns the real
 * count to confirm instead.
 */
export async function deletePolls({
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
      ? { ...pollsWhere({ scope }), id: { in: selection.ids } }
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

  try {
    const pollIds = await prisma.$transaction(async (tx) => {
      const polls = await tx.poll.findMany({ where, select: { id: true } });
      if (selection.mode === "all" && polls.length > selection.confirmedCount) {
        throw new MoreThanConfirmedError(polls.length);
      }
      if (polls.length === 0) {
        return [];
      }
      // The write rechecks the whole filter, so a poll closed, edited or
      // deleted by another request since the read stays as it is, and only
      // the rows this request changed get an activity.
      const deleted = await tx.poll.updateManyAndReturn({
        where: { AND: [where, { id: { in: polls.map(({ id }) => id) } }] },
        data: { deleted: true, deletedAt: new Date() },
        select: { id: true },
      });
      const ids = deleted.map(({ id }) => id);
      if (ids.length === 0) {
        return ids;
      }
      await recordPollActivities(
        tx,
        ids.map((pollId) => ({
          pollId,
          type: "poll_deleted" as const,
          userId,
          payload: {},
        })),
      );
      return ids;
    });

    // Delivery is scoped to the space, so one dispatch covers every poll.
    const [firstPollId] = pollIds;
    if (firstPollId) {
      scheduleWebhookDispatch({ pollId: firstPollId });
    }

    return { ok: true, count: pollIds.length } as const;
  } catch (e) {
    if (e instanceof MoreThanConfirmedError) {
      return { ok: false, reason: "count_changed", count: e.count } as const;
    }
    throw e;
  }
}

/**
 * Assigns a user's space-less polls to the given space. Guest linking can
 * migrate polls before the user has a space (the linking runs ahead of
 * space provisioning on sign-up, and an existing account may have lost all
 * its spaces), so every place that creates a user's space adopts them.
 */
export async function adoptOrphanedPolls({
  userId,
  spaceId,
  source,
}: {
  userId: string;
  spaceId: string;
  source: "setup" | "poll_page";
}) {
  const adoptedOpenCount = await countAdoptableOpenPolls({
    userId,
    spaceId: null,
  });

  await prisma.poll.updateMany({
    where: {
      userId,
      spaceId: null,
    },
    data: {
      spaceId,
    },
  });

  await reportAdoptionOverLimit({
    userId,
    spaceId,
    adoptedOpenCount,
    source,
  });
}

/**
 * Marks inactive polls as deleted. A poll is inactive when every date has
 * passed at least 30 days ago and there has been no activity (poll edits,
 * participant responses, new comments) in the last 30 days. This guarantees
 * polls are kept for at least 30 days after their final date, and activity
 * extends that.
 * Only marks polls as deleted if they belong to spaces without an active
 * subscription or if they don't have a space associated with them.
 */
export async function deleteInactivePolls() {
  // Define the 30-day threshold once
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // Mark inactive polls as deleted in a single query
  const { count: markedDeleted } = await prisma.poll.updateMany({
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
      deletedAt: new Date(),
    },
  });

  return markedDeleted;
}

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
 * Finding due polls probes the options of every open poll. That usually
 * takes seconds, but on a cold compute, or the first run after a mass close
 * leaves hint bits to set, it has taken close to a minute, so the scan runs
 * once, outside any transaction. The closes then go in batches by primary key, each its own
 * short transaction that re-checks the condition, so a poll reopened or given
 * a new option since the scan stays open. Short transactions also keep each
 * batch inside the webhook fan-out's overlap window. Stops starting batches
 * after `budgetMs`; any remainder is picked up by the next run.
 */
export async function autoClosePolls({
  batchSize = AUTO_CLOSE_POLLS_BATCH_SIZE,
  budgetMs = AUTO_CLOSE_POLLS_BUDGET_MS,
}: {
  batchSize?: number;
  budgetMs?: number;
} = {}) {
  const startedAt = Date.now();
  let totalClosed = 0;

  const isDue = Prisma.sql`
    p.status = 'open'
    AND p.deleted = false
    AND EXISTS (SELECT 1 FROM options o WHERE o.poll_id = p.id)
    AND NOT EXISTS (
      SELECT 1 FROM options o
      WHERE o.poll_id = p.id
        AND o.start_time + (CASE WHEN o.duration_minutes = 0
              THEN interval '24 hours'
              ELSE make_interval(mins => o.duration_minutes) END) > (now() AT TIME ZONE 'UTC')
    )
  `;

  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM polls p WHERE ${isDue}
  `;

  for (let i = 0; i < due.length; i += batchSize) {
    if (Date.now() - startedAt >= budgetMs) {
      break;
    }

    const ids = due.slice(i, i + batchSize).map(({ id }) => id);

    const closed = await prisma.$transaction(
      async (tx) => {
        // FOR UPDATE conflicts with the KEY SHARE lock an option insert takes
        // on its poll, so this waits out in-flight inserts and the UPDATE's
        // fresh snapshot sees them. Ordered so overlapping runs can't deadlock.
        await tx.$queryRaw`
          SELECT p.id FROM polls p
          WHERE p.id = ANY(${ids})
          ORDER BY p.id
          FOR UPDATE
        `;

        const rows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE polls p
        SET status = 'closed', closed_reason = 'auto'
        WHERE p.id = ANY(${ids}) AND ${isDue}
        RETURNING p.id
      `;

        await recordPollActivities(
          tx,
          rows.map(({ id }) => ({
            pollId: id,
            type: "poll_closed" as const,
            userId: null,
            payload: { reason: "auto" as const },
          })),
        );

        return rows.length;
      },
      { timeout: 30_000 },
    );

    totalClosed += closed;
  }

  return totalClosed;
}

const REMOVE_DELETED_POLLS_BATCH_SIZE = 100;

/**
 * Remove polls and corresponding data that have been marked deleted for more than 7 days.
 */
export async function removeDeletedPolls() {
  // First get the ids of all the polls that have been marked as deleted for at least 7 days
  let totalDeletedPolls = 0;
  let hasMore = true;

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  while (hasMore) {
    const batch = await prisma.poll.findMany({
      where: {
        deleted: true,
        deletedAt: {
          lt: sevenDaysAgo,
        },
      },
      select: { id: true },
      take: REMOVE_DELETED_POLLS_BATCH_SIZE,
    });

    if (batch.length === 0) {
      hasMore = false;
      break;
    }

    const deleted = await prisma.poll.deleteMany({
      where: {
        id: { in: batch.map((poll) => poll.id) },
      },
    });

    totalDeletedPolls += deleted.count;
  }

  return totalDeletedPolls;
}

/**
 * The two pages that render a poll's responses and comments. Nothing they
 * read is cached, so this only makes the action response carry a fresh
 * render of the page that called it and drops the router's copy of both.
 */
export function revalidatePollPages() {
  // "layout" so the nested /vote route is covered too; as a "page" it
  // would keep serving a response the viewer has just deleted.
  revalidatePath("/[locale]/invite/[urlId]", "layout");
  revalidatePath("/[locale]/(optional-space)/poll/[urlId]", "layout");
}

/**
 * Moves a guest's poll to the account that proved its recovery email, into
 * that account's space, with the guest's own response, comments and activity
 * on it. True when the poll already belongs to that account. False when it is
 * gone, in another account, or was created with another email.
 */
export async function claimGuestPoll({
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
  const ownsPoll = async () =>
    !!(await prisma.poll.findFirst({
      where: { id: pollId, deleted: false, userId },
      select: { id: true },
    }));
  if (await ownsPoll()) {
    return true;
  }

  const claimed = await prisma.$transaction(async (tx) => {
    const poll = await tx.poll.findFirst({
      where: {
        id: pollId,
        deleted: false,
        user: { isAnonymous: true },
        recoveryEmail: { equals: email, mode: "insensitive" },
      },
      select: { userId: true, status: true },
    });

    if (!poll?.userId) {
      return null;
    }
    const guestId = poll.userId;

    // Guarded on the guest still owning it, so a concurrent claim moves
    // nothing twice.
    const { count } = await tx.poll.updateMany({
      where: { id: pollId, userId: guestId, deleted: false },
      data: { userId, spaceId },
    });
    if (count === 0) {
      return null;
    }

    await Promise.all([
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
    ]);

    return { adoptedOpenCount: poll.status === "open" ? 1 : 0 };
  });

  if (!claimed) {
    // Another tab's claim may have landed between the check and the move.
    return ownsPoll();
  }

  await reportAdoptionOverLimit({
    userId,
    spaceId,
    adoptedOpenCount: claimed.adoptedOpenCount,
    source: "claim",
  });

  return true;
}

const lifecycleLogger = createLogger("poll/mutations");

/**
 * Closes a poll from its admin page. The caller proves admin access to the
 * poll; `userId` is the member or guest closing it.
 */
export async function closeManagedPoll({
  pollId,
  userId,
}: {
  pollId: string;
  userId: string;
}) {
  await prisma.$transaction(async (tx) => {
    // Conditional transition, matching closePoll: an already-closed poll
    // keeps its closedReason (so an auto-close stays "auto"), and only the
    // call that actually flips the status appends a lifecycle event —
    // repeated or concurrent calls can't record a close that didn't happen.
    // A scheduled poll is final; closing it would let reopen delete the
    // booked event.
    const { count } = await tx.poll.updateMany({
      where: {
        id: pollId,
        status: { notIn: ["closed", "scheduled"] },
      },
      data: {
        status: "closed",
        closedReason: "manual",
      },
    });

    if (count === 0) {
      return;
    }

    await recordPollActivities(tx, [
      {
        pollId,
        type: "poll_closed",
        userId,
        payload: { reason: "manual" },
      },
    ]);
    scheduleWebhookDispatch({ pollId });
  });
}

/**
 * Reopens a closed or scheduled poll. A scheduled poll's event is canceled
 * and, when `notifyParticipants` is set, its attendees are emailed. The
 * caller proves admin access to the poll; `user` is the member reopening it.
 */
export async function reopenPoll({
  pollId,
  user,
  notifyParticipants,
}: {
  pollId: string;
  user: { id: string; name: string; email: string };
  notifyParticipants: boolean;
}) {
  const { refusal, canceledEventId, organizer } = await prisma.$transaction(
    async (tx) => {
      // Row lock before the capacity check's advisory lock, the order
      // modify takes them in, so the two can't deadlock.
      await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;

      // The slot belongs to the poll's organizer, who may not be the
      // member reopening it.
      const target = await tx.poll.findUnique({
        where: { id: pollId },
        select: {
          status: true,
          userId: true,
          spaceId: true,
          scheduledEventId: true,
          user: { select: { name: true, email: true } },
        },
      });

      if (target?.userId && target.status !== "open") {
        const capacity = await checkOpenPollCapacity(tx, {
          userId: target.userId,
          spaceId: target.spaceId,
        });
        if (!capacity.ok) {
          return {
            refusal: capacity.usage,
            canceledEventId: null,
            organizer: null,
          };
        }
      }

      // Conditional transition: only the call that actually flips the
      // status appends a lifecycle event, so repeated or concurrent calls
      // can't record a reopen that didn't happen.
      const { count } = await tx.poll.updateMany({
        where: {
          id: pollId,
          status: { not: "open" },
        },
        data: {
          status: "open",
          closedReason: null,
          scheduledEventId: null,
        },
      });

      if (count === 0) {
        return { refusal: null, canceledEventId: null, organizer: null };
      }

      // The event is canceled, not deleted: attendees may already hold it
      // in their calendars, and a cancellation is what removes it there.
      let canceledEventId: string | null = null;
      if (target?.scheduledEventId) {
        const canceled = await tx.scheduledEvent.updateMany({
          where: {
            id: target.scheduledEventId,
            status: { not: "canceled" },
          },
          data: { status: "canceled", sequence: { increment: 1 } },
        });
        if (canceled.count > 0) {
          canceledEventId = target.scheduledEventId;
        }
      }

      await recordPollActivities(tx, [
        {
          pollId,
          type: "poll_reopened",
          userId: user.id,
          payload: {},
        },
      ]);
      scheduleWebhookDispatch({ pollId });
      // The booking invite named the poll's owner as organizer, and
      // calendars only honor a cancellation from that same organizer.
      return {
        refusal: null,
        canceledEventId,
        organizer: target?.user ?? null,
      };
    },
  );

  // The reopen has committed, so a failed send is reported, not thrown.
  let notificationsFailed = false;
  if (canceledEventId && notifyParticipants) {
    try {
      await sendScheduledEventCanceledEmails({
        eventId: canceledEventId,
        organizer: organizer ?? { name: user.name, email: user.email },
      });
    } catch (error) {
      lifecycleLogger.error(
        { error, pollId, eventId: canceledEventId },
        "Cancellation emails failed after reopening a scheduled poll",
      );
      notificationsFailed = true;
    }
  }

  if (refusal) {
    return {
      ok: false as const,
      error: { code: "OPEN_POLL_LIMIT_REACHED" as const, usage: refusal },
    };
  }

  return { ok: true as const, canceledEventId, notificationsFailed };
}

/**
 * Copies a poll's settings and options into a new open poll owned by
 * `userId`, in the same space. A Pro feature of the poll's space; a poll
 * outside any space falls back to `activeSpaceTier`, the tier its admin page
 * shows. The caller proves admin access to the source poll.
 */
export async function duplicatePoll({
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
  const poll = await prisma.poll.findUnique({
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
  });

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

  const result = await prisma.$transaction(async (tx) => {
    const capacity = await checkOpenPollCapacity(tx, {
      userId,
      spaceId: poll.spaceId,
    });
    if (!capacity.ok) {
      return capacity;
    }

    const newPoll = await tx.poll.create({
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
        hideParticipants: poll.hideParticipants,
        hideScores: poll.hideScores,
        disableComments: poll.disableComments,
        allowTentativeVotes: poll.allowTentativeVotes,
        kind: poll.kind,
        options: {
          create: poll.options,
        },
      },
    });

    await recordPollActivities(tx, [
      {
        pollId: newPoll.id,
        type: "poll_created",
        userId,
        payload: { title },
      },
    ]);
    scheduleWebhookDispatch({ pollId: newPoll.id });

    return { ok: true as const, newPoll };
  });

  if (!result.ok) {
    return {
      ok: false as const,
      error: {
        code: "OPEN_POLL_LIMIT_REACHED" as const,
        usage: result.usage,
      },
    };
  }

  return { ok: true as const, data: result.newPoll };
}
