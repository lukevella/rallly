import "server-only";

import { sendContentUnassignedEmail } from "@rallly/emails/templates/content-unassigned";
import { sendSpaceInviteEmail } from "@rallly/emails/templates/space-invite";
import { createLogger } from "@rallly/logger";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { Clock, Data, Effect } from "effect";
import { revalidatePath, updateTag } from "next/cache";
import { getInstanceBranding } from "@/emails/branding";
import type { PollActivityWrite } from "@/features/activity/mutations";
import { recordPollActivities } from "@/features/activity/mutations";
import { requestCalendarEntryRemoval } from "@/features/calendars/entry/mutations";
import {
  deleteMemberContacts,
  lockSpaceContacts,
  reassignMemberContacts,
} from "@/features/contact-ownership/mutations";
import { queueEmails } from "@/features/email-queue/mutations";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import { scheduledEventTag } from "@/features/scheduled-event/constants";
import { sendScheduledEventCanceledEmails } from "@/features/scheduled-event/mutations";
import { activeScheduledEventWhere } from "@/features/scheduled-event/utils";
import { getTotalSeatsForSpace } from "@/features/space/data";
import { getUnassignedContentNotice } from "@/features/space/member/data";
import { effectiveSpaceMemberWhere } from "@/features/space/member/utils";
import type { MemberRole } from "@/features/space/schema";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { toDBRole } from "@/features/space/utils";
import { query, transaction, txQuery } from "@/lib/effect/db";

const logger = createLogger("space/member/mutations");

/** The invitee is already a member of the space. */
export class AlreadyMemberError extends Data.TaggedError(
  "AlreadyMemberError",
) {}

/** The user is not a member of the space, or has just left it. */
export class NotSpaceMemberError extends Data.TaggedError(
  "NotSpaceMemberError",
) {}

/** An invite with the same role is already waiting for the invitee. */
export class InvitePendingError extends Data.TaggedError(
  "InvitePendingError",
) {}

/** Every seat the space pays for is taken. */
export class NotEnoughSeatsError extends Data.TaggedError(
  "NotEnoughSeatsError",
) {}

/** The invite email could not be sent, so the invite was withdrawn. */
export class InviteEmailFailedError extends Data.TaggedError(
  "InviteEmailFailedError",
) {}

/** No invite for this user's email: withdrawn, or already accepted. */
export class InviteNotFoundError extends Data.TaggedError(
  "InviteNotFoundError",
) {}

/**
 * The member chosen to receive a removed member's content is not an
 * effective member of the space. Fails the removal transaction, so it rolls
 * back.
 */
export class RecipientNotAvailableError extends Data.TaggedError(
  "RecipientNotAvailableError",
) {}

/** The event has another host by now, or is not in the space. */
export class EventHostChangedError extends Data.TaggedError(
  "EventHostChangedError",
) {}

/** A send that failed; `cause` is the mailer's error. */
class InviteEmailSendError extends Data.TaggedError("InviteEmailSendError")<{
  cause: unknown;
}> {}

/**
 * Keeps a member in the space until the transaction ends, for one that creates
 * something there. Leaving settles what the member created, so nothing may be
 * added behind it: either this waits and fails with `NotSpaceMemberError`, or
 * leaving waits and settles what was added too.
 */
export const lockMembership = Effect.fn("space.member.lockMembership")(
  function* ({ spaceId, userId }: { spaceId: string; userId: string }) {
    // In the order deleting an account or a space takes them, so neither can
    // deadlock with this. Whatever is created would otherwise lock them last,
    // for its foreign keys. Other writes to the rows aren't blocked.
    yield* txQuery(
      (tx) =>
        tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR KEY SHARE`,
    );
    yield* txQuery(
      (tx) =>
        tx.$queryRaw`SELECT id FROM spaces WHERE id = ${spaceId} FOR KEY SHARE`,
    );
    const members = yield* txQuery(
      (tx) => tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM space_members
        WHERE space_id = ${spaceId} AND user_id = ${userId}
        FOR KEY SHARE
      `,
    );
    if (members.length === 0) {
      return yield* new NotSpaceMemberError();
    }
  },
);

/**
 * Keeps a member who takes over content in the space until the transaction
 * ends. Fails with `NotSpaceMemberError` when they aren't an effective member.
 */
export const lockAssignee = Effect.fn("space.member.lockAssignee")(function* ({
  spaceId,
  userId,
}: {
  spaceId: string;
  userId: string;
}) {
  yield* lockMembership({ spaceId, userId });
  const member = yield* txQuery((tx) =>
    tx.spaceMember.findFirst({
      where: { spaceId, ...effectiveSpaceMemberWhere({ userId }) },
      select: { user: { select: { id: true, name: true } } },
    }),
  );
  return member ? member.user : yield* new NotSpaceMemberError();
});

const revalidateMembersPage = Effect.sync(() =>
  revalidatePath("/(space)/(dashboard)/members", "page"),
);

/**
 * Returns false when the user is not an effective member of the space.
 */
export const setActiveSpace = Effect.fn("space.member.setActiveSpace")(
  function* ({ userId, spaceId }: { userId: string; spaceId: string }) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const { count } = yield* query((db) =>
      db.spaceMember.updateMany({
        where: { spaceId, ...effectiveSpaceMemberWhere({ userId }) },
        data: { lastSelectedAt: now },
      }),
    );

    return count > 0;
  },
);

export const inviteMember = Effect.fn("space.member.inviteMember")(function* ({
  spaceId,
  spaceName,
  email,
  role,
  inviter,
}: {
  spaceId: string;
  spaceName: string;
  email: string;
  role: MemberRole;
  inviter: { id: string; name: string; locale?: string };
}) {
  const existingUser = yield* query((db) =>
    db.user.findUnique({
      where: { email },
      include: {
        memberOf: {
          where: { spaceId },
        },
      },
    }),
  );

  if (existingUser?.memberOf && existingUser.memberOf.length > 0) {
    return yield* new AlreadyMemberError();
  }

  const existingInvite = yield* query((db) =>
    db.spaceMemberInvite.findUnique({
      where: {
        spaceId_email: { spaceId, email },
      },
    }),
  );

  if (existingInvite) {
    if (existingInvite.role !== toDBRole(role)) {
      yield* query((db) =>
        db.spaceMemberInvite.update({
          where: { id: existingInvite.id },
          data: { role: toDBRole(role) },
        }),
      );

      yield* revalidateMembersPage;

      return { code: "INVITE_UPDATED" as const };
    }

    return yield* new InvitePendingError();
  }

  // Seat availability only gates new invites
  const [usedSeats, totalSeats] = yield* query((db) =>
    Promise.all([
      db.spaceMember.count({ where: { spaceId } }),
      getTotalSeatsForSpace(spaceId),
    ]),
  );

  if (usedSeats >= totalSeats) {
    return yield* new NotEnoughSeatsError();
  }

  const invite = yield* query((db) =>
    db.spaceMemberInvite.create({
      data: {
        spaceId,
        email,
        role: toDBRole(role),
        inviterId: inviter.id,
      },
    }),
  );

  // Any failure to send, branding lookup included, withdraws the invite.
  yield* Effect.tryPromise({
    try: async () =>
      sendSpaceInviteEmail({
        to: email,
        locale: existingUser?.locale ?? inviter.locale,
        branding: await getInstanceBranding(),
        props: {
          spaceName,
          inviterName: inviter.name,
          spaceRole: role,
          inviteUrl: absoluteUrl(`/accept-invite/${invite.id}`),
        },
      }),
    catch: (cause) => new InviteEmailSendError({ cause }),
  }).pipe(
    Effect.catchTag("InviteEmailSendError", () =>
      query((db) =>
        db.spaceMemberInvite.delete({ where: { id: invite.id } }),
      ).pipe(Effect.andThen(Effect.fail(new InviteEmailFailedError()))),
    ),
  );

  yield* revalidateMembersPage;

  return { code: "INVITE_SENT" as const };
});

export const acceptInvite = Effect.fn("space.member.acceptInvite")(function* ({
  spaceId,
  user,
}: {
  spaceId: string;
  user: { id: string; email: string };
}) {
  const invite = yield* query((db) =>
    db.spaceMemberInvite.findUnique({
      where: {
        spaceId_email: { spaceId, email: user.email },
      },
    }),
  );

  if (!invite) {
    return yield* new InviteNotFoundError();
  }

  const memberCount = yield* transaction(
    Effect.gen(function* () {
      const [usedSeats, totalSeats] = yield* txQuery((tx) =>
        Promise.all([
          tx.spaceMember.count({ where: { spaceId } }),
          getTotalSeatsForSpace(spaceId),
        ]),
      );

      if (usedSeats >= totalSeats) {
        return yield* new NotEnoughSeatsError();
      }

      yield* txQuery((tx) =>
        tx.spaceMember.create({
          data: {
            spaceId,
            userId: user.id,
            role: invite.role,
          },
        }),
      );

      yield* txQuery((tx) =>
        tx.spaceMemberInvite.delete({
          where: { id: invite.id },
        }),
      );

      return usedSeats + 1;
    }),
  );

  // The membership is in; failing to make it the active space is not
  // worth failing the accept for.
  yield* setActiveSpace({ userId: user.id, spaceId }).pipe(
    Effect.catchTag("DatabaseError", (error) =>
      Effect.sync(() =>
        logger.warn(
          { error: error.cause },
          "Failed to update user's active space",
        ),
      ),
    ),
  );

  yield* revalidateMembersPage;

  return { memberCount };
});

export const cancelInvite = Effect.fn("space.member.cancelInvite")(function* ({
  inviteId,
}: {
  inviteId: string;
}) {
  yield* query((db) =>
    db.spaceMemberInvite.delete({
      where: { id: inviteId },
    }),
  );

  yield* revalidateMembersPage;
});

/** Content in one space, by id. */
export type SpaceContentIds = {
  pollIds: string[];
  eventIds: string[];
  eventTypeIds: string[];
  sheetIds: string[];
};

/**
 * Everything the user has in the space that hasn't been deleted. The rows stay
 * locked until the transaction ends, so none can be reassigned after it was
 * listed, and one that is being reassigned is waited for and left out. Polls
 * before events, the order reassigning takes them in.
 */
const lockOwnedContent = Effect.fnUntraced(function* ({
  spaceId,
  userId,
}: {
  spaceId: string;
  userId: string;
}) {
  const polls = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM polls
      WHERE space_id = ${spaceId} AND user_id = ${userId} AND NOT deleted
      ORDER BY id
      FOR NO KEY UPDATE
    `,
  );
  const events = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM scheduled_events
      WHERE space_id = ${spaceId} AND user_id = ${userId} AND deleted_at IS NULL
      ORDER BY id
      FOR NO KEY UPDATE
    `,
  );
  const eventTypes = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM event_types
      WHERE space_id = ${spaceId} AND host_id = ${userId} AND NOT deleted
      ORDER BY id
      FOR NO KEY UPDATE
    `,
  );
  const sheets = yield* txQuery(
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM sheets
      WHERE space_id = ${spaceId} AND host_id = ${userId} AND NOT deleted
      ORDER BY id
      FOR NO KEY UPDATE
    `,
  );

  return {
    pollIds: polls.map(({ id }) => id),
    eventIds: events.map(({ id }) => id),
    eventTypeIds: eventTypes.map(({ id }) => id),
    sheetIds: sheets.map(({ id }) => id),
  } satisfies SpaceContentIds;
});

/**
 * Makes the recipient the organizer of the given content, whatever its
 * status. Ids outside the space are ignored. Each poll that changes hands
 * records poll_organizer_changed so its history explains the new organizer.
 */
const reassignSpaceContent = Effect.fnUntraced(function* ({
  spaceId,
  actorId,
  toUserId,
  reason,
  content,
}: {
  spaceId: string;
  actorId: string;
  toUserId: string;
  reason: "member_removed";
  content: SpaceContentIds;
}) {
  const recipient = yield* txQuery((tx) =>
    tx.user.findUniqueOrThrow({
      where: { id: toUserId },
      select: { id: true, name: true },
    }),
  );

  const polls = yield* txQuery((tx) =>
    tx.poll.findMany({
      where: {
        id: { in: content.pollIds },
        spaceId,
        userId: { not: toUserId },
      },
      select: { id: true, user: { select: { id: true, name: true } } },
    }),
  );

  yield* txQuery((tx) =>
    tx.poll.updateMany({
      where: { id: { in: content.pollIds }, spaceId },
      data: { userId: toUserId },
    }),
  );
  yield* txQuery((tx) =>
    tx.scheduledEvent.updateMany({
      where: { id: { in: content.eventIds }, spaceId },
      data: { userId: toUserId },
    }),
  );
  yield* txQuery((tx) =>
    tx.eventType.updateMany({
      where: { id: { in: content.eventTypeIds }, spaceId },
      data: { hostId: toUserId },
    }),
  );
  yield* txQuery((tx) =>
    tx.sheet.updateMany({
      where: { id: { in: content.sheetIds }, spaceId },
      data: { hostId: toUserId },
    }),
  );

  yield* recordPollActivities(
    polls.flatMap((poll): PollActivityWrite[] =>
      poll.user
        ? [
            {
              pollId: poll.id,
              type: "poll_organizer_changed",
              userId: actorId,
              payload: { from: poll.user, to: recipient, reason },
            },
          ]
        : [],
    ),
  );
});

/**
 * Cancels the given events that are still ahead and returns their ids. Their
 * host is leaving the space, and an event doesn't go on without them. Call
 * `sendMemberEventsCanceledEmails` once the transaction commits.
 */
const cancelActiveEvents = Effect.fnUntraced(function* ({
  spaceId,
  eventIds,
  now,
  timeZone,
}: {
  spaceId: string;
  eventIds: string[];
  now: Date;
  timeZone: string;
}) {
  const events = yield* txQuery((tx) =>
    tx.scheduledEvent.updateManyAndReturn({
      where: {
        id: { in: eventIds },
        spaceId,
        ...activeScheduledEventWhere({ now, timeZone }),
      },
      data: { status: "canceled", sequence: { increment: 1 } },
      select: { id: true },
    }),
  );
  const canceledEventIds = events.map(({ id }) => id);
  // Removed from the host's calendar by the scheduled run.
  yield* requestCalendarEntryRemoval({ scheduledEventIds: canceledEventIds });
  return canceledEventIds;
});

/**
 * Tells the attendees of a former member's events that they are canceled. The
 * member has already left, so a failure is logged and never thrown.
 */
export const sendMemberEventsCanceledEmails = Effect.fn(
  "space.member.sendMemberEventsCanceledEmails",
)(function* ({
  eventIds,
  host,
}: {
  eventIds: string[];
  /** The former member. Calendars only honor a cancellation from them. */
  host: { name: string; email: string };
}) {
  for (const eventId of eventIds) {
    const logFailure = (error: unknown) =>
      Effect.sync(() =>
        logger.error(
          { error, eventId },
          "Failed to send cancellation emails for a former member's event",
        ),
      );
    yield* sendScheduledEventCanceledEmails({ eventId, organizer: host }).pipe(
      Effect.catchTag("DatabaseError", (error) => logFailure(error.cause)),
      Effect.catchDefect(logFailure),
    );
  }
});

/**
 * Leaves everything a member created in the space without an owner, for an
 * admin to assign, and cancels their events that are still ahead. Returns what
 * changed. Their contacts are not included.
 */
export const unassignMemberContent = Effect.fn(
  "space.member.unassignMemberContent",
)(function* ({
  spaceId,
  userId,
  now,
  timeZone,
}: {
  spaceId: string;
  userId: string;
  now: Date;
  timeZone: string;
}) {
  // Matched by owner, not by ids read earlier, and polls before events: a
  // poll that is being booked is waited for, and its new event found.
  const polls = yield* txQuery((tx) =>
    tx.poll.updateManyAndReturn({
      where: { spaceId, userId, deleted: false },
      data: { userId: null },
      select: { id: true },
    }),
  );
  const events = yield* txQuery((tx) =>
    tx.scheduledEvent.updateManyAndReturn({
      where: { spaceId, userId, deletedAt: null },
      data: { userId: null },
      select: { id: true },
    }),
  );
  const canceledEventIds = yield* cancelActiveEvents({
    spaceId,
    eventIds: events.map(({ id }) => id),
    now,
    timeZone,
  });
  const eventTypes = yield* txQuery((tx) =>
    tx.eventType.updateManyAndReturn({
      where: { spaceId, hostId: userId, deleted: false },
      data: { hostId: null },
      select: { id: true },
    }),
  );
  const sheets = yield* txQuery((tx) =>
    tx.sheet.updateManyAndReturn({
      where: { spaceId, hostId: userId, deleted: false },
      data: { hostId: null },
      select: { id: true },
    }),
  );

  return {
    contentIds: {
      pollIds: polls.map(({ id }) => id),
      eventIds: events.map(({ id }) => id),
      eventTypeIds: eventTypes.map(({ id }) => id),
      sheetIds: sheets.map(({ id }) => id),
    } satisfies SpaceContentIds,
    canceledEventIds,
  };
});

/**
 * Makes a member the host of an event, whether or not it has one now, and the
 * organizer of its poll when the two have the same owner. Fails with
 * `EventHostChangedError` when the event is no longer `fromUserId`'s, and with
 * `NotSpaceMemberError` when the member can't take it.
 *
 * Only Rallly's record changes. An event in the previous host's calendar stays
 * there, with its video call, and is still removed from there on cancellation.
 */
export const assignScheduledEvent = Effect.fn(
  "space.member.assignScheduledEvent",
)(function* ({
  eventId,
  spaceId,
  fromUserId,
  toUserId,
  actorId,
}: {
  eventId: string;
  spaceId: AuthorizedSpaceId;
  /** Null for an event nobody is assigned to. */
  fromUserId: string | null;
  toUserId: string;
  actorId: string;
}) {
  yield* transaction(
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

      // The poll first, the order assigning a poll takes, so the two can't
      // deadlock.
      const polls = yield* txQuery((tx) =>
        tx.poll.updateManyAndReturn({
          where: {
            events: { some: { id: eventId } },
            spaceId,
            userId: fromUserId,
            deleted: false,
          },
          data: { userId: toUserId },
          select: { id: true },
        }),
      );

      const { count } = yield* txQuery((tx) =>
        tx.scheduledEvent.updateMany({
          where: { id: eventId, spaceId, userId: fromUserId, deletedAt: null },
          data: { userId: toUserId },
        }),
      );
      if (count === 0) {
        return yield* new EventHostChangedError();
      }

      yield* recordPollActivities(
        polls.map((poll) => ({
          pollId: poll.id,
          type: "poll_organizer_changed",
          userId: actorId,
          payload: {
            ...(previous && { from: previous }),
            to: assignee,
            reason: "assigned",
          },
        })),
      );
    }),
  );

  yield* Effect.sync(() => updateTag(scheduledEventTag(eventId)));
});

/** Soft deletes the given content. */
const deleteSpaceContent = Effect.fnUntraced(function* ({
  spaceId,
  actorId,
  content,
  now,
}: {
  spaceId: string;
  actorId: string;
  content: SpaceContentIds;
  now: Date;
}) {
  const polls = yield* txQuery((tx) =>
    tx.poll.findMany({
      where: { id: { in: content.pollIds }, spaceId, deletedAt: null },
      select: { id: true },
    }),
  );
  yield* txQuery((tx) =>
    tx.poll.updateMany({
      where: { id: { in: polls.map(({ id }) => id) } },
      data: { deleted: true, deletedAt: now },
    }),
  );
  // The webhook outbox: the scheduled delivery run sends poll.deleted.
  yield* recordPollActivities(
    polls.map(({ id }) => ({
      pollId: id,
      type: "poll_deleted" as const,
      userId: actorId,
      payload: {},
    })),
  );

  yield* txQuery((tx) =>
    tx.scheduledEvent.updateMany({
      where: { id: { in: content.eventIds }, spaceId, deletedAt: null },
      data: { deletedAt: now },
    }),
  );

  yield* txQuery((tx) =>
    tx.eventType.updateMany({
      where: { id: { in: content.eventTypeIds }, spaceId, deleted: false },
      data: { deleted: true, deletedAt: now },
    }),
  );
  yield* txQuery((tx) =>
    tx.sheet.updateMany({
      where: { id: { in: content.sheetIds }, spaceId, deleted: false },
      data: { deleted: true, deletedAt: now },
    }),
  );
});

/**
 * Removes the membership and settles everything the member created in the
 * space, in one transaction so a failure leaves the membership in place. Their
 * events that are still ahead are canceled. The rest is reassigned to a
 * current, effective member of the space, left without an owner, or deleted.
 */
export const removeMember = Effect.fn("space.member.removeMember")(function* ({
  memberId,
  actor,
  content,
  timeZone,
}: {
  memberId: string;
  actor: { id: string };
  content: { reassignToUserId: string } | { unassign: true } | { delete: true };
  timeZone: string;
}) {
  const now = new Date(yield* Clock.currentTimeMillis);

  const result = yield* transaction(
    Effect.gen(function* () {
      const {
        spaceId,
        userId,
        user: member,
      } = yield* txQuery((tx) =>
        tx.spaceMember.findUniqueOrThrow({
          where: { id: memberId },
          select: {
            spaceId: true,
            userId: true,
            user: { select: { name: true, email: true } },
          },
        }),
      );
      // Before the delete, as when leaving, so the two can't deadlock.
      yield* lockSpaceContacts({ spaceId });
      yield* txQuery((tx) =>
        tx.spaceMember.delete({
          where: { id: memberId },
        }),
      );

      let contentIds = yield* lockOwnedContent({
        spaceId,
        userId,
      });
      // Before the rest is settled: none of the outcomes keeps them going.
      const canceledEventIds = yield* cancelActiveEvents({
        spaceId,
        eventIds: contentIds.eventIds,
        now,
        timeZone,
      });

      if ("reassignToUserId" in content) {
        // Checked after the delete so the member leaving can't receive it.
        const recipient = yield* txQuery((tx) =>
          tx.spaceMember.findFirst({
            where: {
              spaceId,
              ...effectiveSpaceMemberWhere({
                userId: content.reassignToUserId,
              }),
            },
            select: { id: true },
          }),
        );

        if (!recipient) {
          // Failing rolls the delete back.
          return yield* new RecipientNotAvailableError();
        }

        yield* reassignSpaceContent({
          spaceId,
          actorId: actor.id,
          toUserId: content.reassignToUserId,
          reason: "member_removed",
          content: contentIds,
        });
        yield* reassignMemberContacts({
          spaceId,
          fromUserId: userId,
          toUserId: content.reassignToUserId,
        });
      } else if ("unassign" in content) {
        // Everything is locked, so this finds no other event to cancel.
        ({ contentIds } = yield* unassignMemberContent({
          spaceId,
          userId,
          now,
          timeZone,
        }));
        yield* deleteMemberContacts({ spaceId, userId });
      } else {
        yield* deleteSpaceContent({
          spaceId,
          actorId: actor.id,
          content: contentIds,
          now,
        });
        yield* deleteMemberContacts({ spaceId, userId });
      }

      const memberCount = yield* txQuery((tx) =>
        tx.spaceMember.count({
          where: { spaceId },
        }),
      );

      return {
        spaceId,
        removedUserId: userId,
        member,
        memberCount,
        contentIds,
        canceledEventIds,
      };
    }),
  );

  yield* sendMemberEventsCanceledEmails({
    eventIds: result.canceledEventIds,
    host: result.member,
  });

  yield* Effect.sync(() => {
    for (const eventId of result.contentIds.eventIds) {
      updateTag(scheduledEventTag(eventId));
    }

    logger.info(
      {
        spaceId: result.spaceId,
        actorId: actor.id,
        removedUserId: result.removedUserId,
        memberCount: result.memberCount,
        outcome:
          "reassignToUserId" in content
            ? "reassign"
            : "unassign" in content
              ? "unassign"
              : "delete",
        recipientUserId:
          "reassignToUserId" in content ? content.reassignToUserId : null,
        pollCount: result.contentIds.pollIds.length,
        eventCount: result.contentIds.eventIds.length,
        eventTypeCount: result.contentIds.eventTypeIds.length,
        sheetCount: result.contentIds.sheetIds.length,
        canceledEventCount: result.canceledEventIds.length,
        ...result.contentIds,
        canceledEventIds: result.canceledEventIds,
      },
      "Space member removed",
    );
  });

  if ("unassign" in content && result.contentIds.pollIds.length > 0) {
    yield* queueContentUnassignedEmails({
      spaceIds: [result.spaceId],
      actorId: actor.id,
    });
  }

  yield* revalidateMembersPage;

  return {
    removedUserId: result.removedUserId,
    memberCount: result.memberCount,
  };
});

export const changeMemberRole = Effect.fn("space.member.changeMemberRole")(
  function* ({ memberId, role }: { memberId: string; role: MemberRole }) {
    yield* query((db) =>
      db.spaceMember.update({
        where: { id: memberId },
        data: { role: toDBRole(role) },
      }),
    );

    yield* revalidateMembersPage;
  },
);

/**
 * Queues one email per space to its owner, unless the owner is the one who
 * left the content unassigned. Call it after the change commits: the emails
 * refer to the owners, whose accounts would otherwise be locked last. The
 * content is unassigned either way, so a failure is only logged.
 */
export const queueContentUnassignedEmails = Effect.fn(
  "space.member.queueContentUnassignedEmails",
)(
  function* ({ spaceIds, actorId }: { spaceIds: string[]; actorId: string }) {
    if (spaceIds.length === 0) {
      return;
    }
    const spaces = yield* query((db) =>
      db.space.findMany({
        where: { id: { in: spaceIds }, ownerId: { not: actorId } },
        select: { id: true, ownerId: true },
      }),
    );
    for (const { id, ownerId } of spaces) {
      yield* transaction(
        queueEmails({
          kind: "content_unassigned",
          userId: ownerId,
          batchId: id,
          subjectIds: [id],
        }),
      );
    }
  },
  Effect.catchTag("DatabaseError", ({ cause }) =>
    Effect.sync(() =>
      logger.error(
        { error: cause },
        "Failed to queue the email about unassigned content",
      ),
    ),
  ),
);

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

/**
 * The queue handler for `content_unassigned`. The subject is the space, whose
 * polls are read again now: once they are all assigned or deleted, the owner
 * has nothing to do.
 */
export const sendContentUnassigned = Effect.fn(
  "space.member.sendContentUnassigned",
)(function* ({ subjectId }: { id: string; subjectId: string }) {
  const notice = yield* Effect.tryPromise({
    try: () => getUnassignedContentNotice({ spaceId: subjectId }),
    catch: failWith("Failed to load the space"),
  });
  if (!notice) {
    return yield* new QueuedEmailSkipped({ reason: "Space no longer exists" });
  }
  const { owner, pollCount } = notice;
  if (owner.deletedAt || owner.banned) {
    return yield* new QueuedEmailSkipped({ reason: "Owner is not active" });
  }
  if (pollCount === 0) {
    return yield* new QueuedEmailSkipped({ reason: "Nothing is unassigned" });
  }

  const branding = yield* Effect.tryPromise({
    try: () => getInstanceBranding(),
    catch: failWith("Failed to load branding"),
  });
  const sent = yield* Effect.tryPromise({
    try: () =>
      sendContentUnassignedEmail({
        to: owner.email,
        locale: owner.locale ?? "en",
        branding,
        props: {
          spaceName: notice.name,
          pollsUrl: absoluteUrl("/polls?member=unassigned"),
        },
      }),
    catch: failWith("Failed to send the email about unassigned content"),
  });
  // The mailer logs and swallows transport failures.
  if (!sent) {
    return yield* new QueuedEmailFailed({ message: "Transport failed" });
  }
});
