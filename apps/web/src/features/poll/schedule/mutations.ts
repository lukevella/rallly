import "server-only";

import type { Prisma } from "@rallly/database";
import { prisma } from "@rallly/database";
import { sendFinalizeHostEmail } from "@rallly/emails/templates/finalized-host";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { generateAccessToken, nanoid } from "@rallly/utils/nanoid";
import { Clock, Data, Effect } from "effect";
import { after } from "next/server";
import { getInstanceBranding } from "@/emails/branding";
import { toEmailConferencing } from "@/emails/conferencing";
import { sendsParticipantEmails } from "@/emails/participants";
import { scheduleQueuedEmailDelivery } from "@/emails/queue";
import { recordPollActivities } from "@/features/activity/mutations";
import { resolveSpaceTier } from "@/features/billing/utils";
import { parsePollConferencing } from "@/features/conferencing/data";
import type {
  Conferencing,
  ConferencingProvider,
  PollConferencing,
} from "@/features/conferencing/schema";
import { createConferencingMeeting } from "@/features/conferencing/service";
import {
  conferencingProviderLabels,
  getConferencingUri,
} from "@/features/conferencing/utils";
import { chargeEmailBudget } from "@/features/email-budget/mutations";
import type { EmailBudgetStore } from "@/features/email-budget/service";
import { queueEmails } from "@/features/email-queue/mutations";
import type { ScheduleNotify } from "@/features/poll/schedule/types";
import {
  getScheduledEventTimes,
  resolveNotifyParticipantIds,
} from "@/features/poll/schedule/utils";
import {
  getChosenOptionRank,
  getEventTimeZone,
  getFinalizeTiming,
  summarizeNotifySelection,
} from "@/features/poll/utils";
import { formatEventDateTime } from "@/features/scheduled-event/utils";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import type { DatabaseError } from "@/lib/effect/db";
import { fromPrisma } from "@/lib/effect/db";
import { track } from "@/lib/posthog";
import { anchorFloatingTime, createIcsEvent } from "@/lib/utils/ics";

type ConferencingFailureCode =
  | "CONFERENCING_NOT_CONNECTED"
  | "CONFERENCING_MISSING_PERMISSION"
  | "CONFERENCING_CANNOT_HOST"
  | "CONFERENCING_FAILED";

const conferencingFailureCodes = {
  not_connected: "CONFERENCING_NOT_CONNECTED",
  missing_permission: "CONFERENCING_MISSING_PERMISSION",
  cannot_host: "CONFERENCING_CANNOT_HOST",
  provider_error: "CONFERENCING_FAILED",
} as const;

async function mintConferencing({
  userId,
  conferencing,
  title,
  start,
  end,
  timeZone,
}: {
  userId: string;
  conferencing: PollConferencing | null;
  title: string;
  start: Date;
  end: Date;
  timeZone: string | null | undefined;
}): Promise<
  | { ok: true; conferencing: Conferencing | null }
  | {
      ok: false;
      provider: Exclude<ConferencingProvider, "custom">;
      reason: keyof typeof conferencingFailureCodes;
    }
> {
  if (!conferencing) {
    return { ok: true, conferencing: null };
  }

  // A pasted link is already the stored shape; nothing to mint. A call named
  // without a link has nothing the event can carry.
  if (conferencing.provider === "custom") {
    return {
      ok: true,
      conferencing: conferencing.uri
        ? {
            provider: "custom",
            uri: conferencing.uri,
            label: conferencing.label,
          }
        : null,
    };
  }

  const result = await createConferencingMeeting({
    userId,
    provider: conferencing.provider,
    title,
    start,
    end,
    timeZone,
  });

  if (result.ok) {
    return { ok: true, conferencing: result.conferencing };
  }

  return { ok: false, provider: conferencing.provider, reason: result.reason };
}

const participantSelect = {
  id: true,
  name: true,
  email: true,
  locale: true,
  timeZone: true,
  userId: true,
  user: {
    select: {
      email: true,
      timeZone: true,
    },
  },
  votes: {
    select: {
      optionId: true,
      type: true,
    },
  },
} satisfies Prisma.ParticipantSelect;

type ScheduleParticipant = Prisma.ParticipantGetPayload<{
  select: typeof participantSelect;
}>;

const inviteStatusByVote = {
  yes: "accepted",
  ifNeedBe: "tentative",
  no: "declined",
} as const;

const inviteStatusRank = {
  accepted: 0,
  tentative: 1,
  declined: 2,
  pending: 3,
};

/**
 * One invite per address on the event, and the uids of those to email. A
 * poll can have several participants sharing an email; an event holds at
 * most one invite per email, so they collapse, keeping the most committal
 * response (accepted > tentative > declined > pending) so a stale "no"
 * duplicate can't bury an "accepted". No vote on the option is pending, not
 * declined: the invitee never answered. An address is emailed when any
 * participant behind it was selected.
 */
function buildInvites({
  participants,
  optionId,
  notifyParticipantIds,
  floating,
  displayTimeZone,
  eventTimeZone,
}: {
  participants: ScheduleParticipant[];
  optionId: string;
  notifyParticipantIds: string[];
  floating: boolean;
  displayTimeZone: string | null;
  eventTimeZone: string | null;
}) {
  const invitesByEmail = new Map<
    string,
    {
      uid: string;
      token: string;
      inviteeName: string;
      inviteeEmail: string;
      inviteeTimeZone: string | null | undefined;
      inviteeLocale: string | null;
      status: keyof typeof inviteStatusRank;
    }
  >();
  const notifyIds = new Set(notifyParticipantIds);
  const notifyEmails = new Set(
    participants.flatMap((p) =>
      p.email && notifyIds.has(p.id) ? [p.email.trim().toLowerCase()] : [],
    ),
  );
  for (const p of participants) {
    if (!p.email) continue;
    const vote = p.votes.find((v) => v.optionId === optionId)?.type;
    const status = vote ? inviteStatusByVote[vote] : "pending";
    const key = p.email.trim().toLowerCase();
    const existing = invitesByEmail.get(key);
    if (
      existing &&
      inviteStatusRank[existing.status] <= inviteStatusRank[status]
    ) {
      continue;
    }
    invitesByEmail.set(key, {
      uid: nanoid(),
      token: generateAccessToken(),
      inviteeName: p.name,
      inviteeEmail: p.email,
      // A pinned zone is the point of pinning, so it wins. Otherwise the
      // invitee's own zone, then the event's.
      inviteeTimeZone: floating
        ? (p.user?.timeZone ?? p.timeZone)
        : (displayTimeZone ?? p.user?.timeZone ?? p.timeZone ?? eventTimeZone),
      inviteeLocale: p.locale,
      status,
    });
  }
  return {
    invites: Array.from(invitesByEmail.values()),
    notifyInviteUids: Array.from(invitesByEmail)
      .filter(([key]) => notifyEmails.has(key))
      .map(([, invite]) => invite.uid),
  };
}

/**
 * The conferencing provider call rejected rather than answering with a
 * refusal. Not an outcome the caller renders: it becomes a defect, so the
 * caller's error handler sees the provider's error as it was thrown.
 */
class ConferencingRequestError extends Data.TaggedError(
  "ConferencingRequestError",
)<{ cause: unknown }> {}

// Thrown inside the booking's transaction to roll it back, then read off the
// DatabaseError that carries it out of `fromPrisma`.
class ScheduleRefused extends Error {
  constructor(
    readonly reason:
      | "notFound"
      | "alreadyScheduled"
      | "optionNotFound"
      | "unknownParticipants",
  ) {
    super(reason);
  }
}

export type SchedulePollResult =
  | {
      ok: true;
      scheduledEvent: {
        id: string;
        start: Date;
        end: Date;
        allDay: boolean;
        timeZone: string | null;
      };
      /** Who the caller chose to notify, as recorded on the activity and webhook. */
      notifyParticipantIds: string[];
      /** Selected participants the email budget did not allow. */
      skippedNotifications: number;
      participantCount: number;
    }
  | {
      ok: false;
      reason:
        | "notFound"
        | "optionNotFound"
        | "alreadyScheduled"
        | "unknownParticipants";
    }
  | {
      ok: false;
      reason: "conferencingFailed";
      code: ConferencingFailureCode;
      message: string;
    };

/**
 * Schedules a poll on one of its options: creates the scheduled event,
 * records `poll_scheduled`, emits `poll.scheduled` and emails the selected
 * participants unless the space sends its own participant emails. The
 * selection is recorded either way. The caller proves access to the poll;
 * `userId` is the member scheduling it.
 */
export const schedulePoll = Effect.fn("pollSchedule.schedulePoll")(
  function* ({
    pollId,
    optionId,
    userId,
    notify,
    notifyOrganizer = true,
    spaceId: scopeSpaceId,
    source,
  }: {
    pollId: string;
    optionId: string;
    userId: string;
    notify: ScheduleNotify;
    /** Whether the organizer gets the "Date booked" email. API callers may opt out. */
    notifyOrganizer?: boolean;
    /** Restricts the poll to a space, for callers whose proof is the space (API keys). */
    spaceId?: AuthorizedSpaceId;
    source: "app" | "api";
  }): Effect.fn.Return<
    SchedulePollResult,
    DatabaseError | ConferencingRequestError,
    EmailBudgetStore
  > {
    const poll = yield* fromPrisma(() =>
      prisma.poll.findFirst({
        where: {
          id: pollId,
          deleted: false,
          ...(scopeSpaceId ? { spaceId: scopeSpaceId } : {}),
        },
        select: {
          id: true,
          createdAt: true,
          timeZone: true,
          displayTimeZone: true,
          floating: true,
          title: true,
          location: true,
          conferencing: true,
          status: true,
          description: true,
          spaceId: true,
          space: { select: { tier: true, selfManagedParticipantEmails: true } },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              locale: true,
              timeFormat: true,
              timeZone: true,
            },
          },
          participants: { select: participantSelect },
        },
      }),
    );

    if (!poll) {
      return { ok: false, reason: "notFound" };
    }

    const { spaceId, user: host, space } = poll;

    if (!host) {
      return yield* Effect.die(new Error(`Poll ${poll.id} has no user`));
    }

    if (!spaceId || !space) {
      return yield* Effect.die(new Error(`Poll ${poll.id} has no space`));
    }

    // A second booking would mint a second meeting and orphan the first
    // event, so a poll is booked once. Checked before the option, so a repeat
    // request gets the conflict whatever option it names.
    if (poll.status === "scheduled") {
      return { ok: false, reason: "alreadyScheduled" };
    }

    const option = yield* fromPrisma(() =>
      prisma.option.findFirst({
        where: {
          id: optionId,
          // Access was proven for this poll, so the option must belong to it: an
          // unscoped lookup would let an admin schedule one poll with another
          // poll's option.
          pollId: poll.id,
        },
        select: {
          startTime: true,
          duration: true,
        },
      }),
    );

    if (!option) {
      return { ok: false, reason: "optionNotFound" };
    }

    // Checked again under the lock below. Refusing here first avoids minting
    // a meeting for a request that names someone who is not on the poll.
    if (
      !resolveNotifyParticipantIds({ notify, participants: poll.participants })
    ) {
      return { ok: false, reason: "unknownParticipants" };
    }

    const eventTimeZone = getEventTimeZone({
      floating: poll.floating,
      displayTimeZone: poll.displayTimeZone,
      timeZone: poll.timeZone,
      ownerTimeZone: host.timeZone,
    });
    const eventTimes = getScheduledEventTimes({
      startTime: option.startTime,
      duration: option.duration,
      // A legacy mixed poll stored its date-only options at midnight in the
      // zone they were entered in, so all-day dates are decoded with it.
      timeZone: option.duration > 0 ? eventTimeZone : poll.timeZone,
    });

    const eventId = nanoid();
    const uid = `${eventId}@rallly.co`;

    const pollConferencing = parsePollConferencing(poll.conferencing, {
      pollId: poll.id,
    });

    // A floating time is read as the host's wall clock: the meeting and the
    // host's calendar copy must name the same instant, so both are anchored
    // in the host's zone. The stored event stays floating.
    const hostAnchoredTimes =
      poll.floating && !eventTimes.allDay && host.timeZone
        ? anchorFloatingTime({
            start: eventTimes.start,
            end: eventTimes.end,
            timeZone: host.timeZone,
          })
        : undefined;
    const hostTimes = hostAnchoredTimes
      ? { ...hostAnchoredTimes, timeZone: host.timeZone }
      : eventTimes;

    // The meeting is minted before anything is written: a failed provider
    // call leaves the poll open so the organizer can fix the connection and
    // try again, instead of an event going out without a link. The poll
    // owner's account hosts the meeting, whichever member books it.
    const minted = yield* Effect.tryPromise({
      try: () =>
        mintConferencing({
          userId: host.id,
          conferencing: pollConferencing,
          title: poll.title,
          start: hostTimes.start,
          end: hostTimes.end,
          timeZone: hostTimes.timeZone,
        }),
      catch: (cause) => new ConferencingRequestError({ cause }),
    });

    if (!minted.ok) {
      const label = conferencingProviderLabels[minted.provider];
      const code = conferencingFailureCodes[minted.reason];
      return {
        ok: false,
        reason: "conferencingFailed",
        code,
        message: `${label} meeting could not be created (${code})`,
      };
    }

    const { conferencing } = minted;

    // The calendar entry carries the join link the same way the event API
    // does: as the location when there is no place, and in the description.
    const conferencingUri = conferencing
      ? getConferencingUri(conferencing)
      : undefined;
    const emailConferencing = conferencing
      ? toEmailConferencing(conferencing)
      : undefined;

    // Built before anything is written, so a failure leaves the poll open
    // rather than scheduled without the host's calendar copy.
    const hostIcs = createIcsEvent({
      uid,
      sequence: 0,
      title: poll.title,
      location: poll.location || conferencingUri,
      description:
        [poll.description, conferencingUri].filter(Boolean).join("\n\n") ||
        undefined,
      start: hostTimes.start,
      end: hostTimes.end,
      allDay: eventTimes.allDay,
      timeZone: hostTimes.timeZone ?? undefined,
      organizer: {
        name: host.name,
        email: host.email,
      },
      // The host is the organizer, so this copy is a plain import. A
      // REQUEST from yourself is an invitation Google Calendar can't accept.
      method: "publish",
    });

    if (hostIcs.error || !hostIcs.value) {
      return yield* Effect.die(
        new Error(
          `Failed to generate ics: ${hostIcs.error?.message ?? "empty"}`,
        ),
      );
    }

    const hostIcsContent = hostIcs.value;

    // The budget is charged inside the transaction's callback, which is Promise
    // code, so it runs there with the services this Effect was given.
    const budgetContext = yield* Effect.context<EmailBudgetStore>();

    const committed = yield* fromPrisma(() =>
      prisma.$transaction(
        async (tx) => {
          // Everything read before the meeting was minted may have changed while
          // the provider call ran. Under the row lock that option edits, votes and
          // responses take, the booking is checked and built from what is
          // committed now: a deletion, a competing booking, a removed or retimed
          // option or a removed selected participant is refused, and the invites,
          // recipients and RSVP statuses use the current responses. A meeting
          // minted for a refused booking stays with the provider: there is no API
          // here to delete it.

          // Waiting on a lock is the one unbounded step. Capping each wait
          // keeps both locks inside 8 of the transaction's 15 seconds, so the
          // reads and the budget's 2 second fallback always have room.
          await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;

          // The space is locked before the poll, the order a space deletion
          // takes them in, so the two cannot deadlock. Its email setting is
          // read here too, so recipients follow the committed value.
          const [lockedSpace] = await tx.$queryRaw<
            { self_managed_participant_emails: boolean }[]
          >`
        SELECT self_managed_participant_emails
        FROM spaces WHERE id = ${spaceId} FOR KEY SHARE
      `;
          if (!lockedSpace) {
            throw new ScheduleRefused("notFound");
          }
          const [locked] = await tx.$queryRaw<
            {
              status: string;
              deleted: boolean;
              hide_participants: boolean;
              time_zone: string | null;
              display_time_zone: string | null;
              floating: boolean;
              space_id: string | null;
            }[]
          >`
        SELECT status, deleted, hide_participants, time_zone,
          display_time_zone, floating, space_id
        FROM polls WHERE id = ${poll.id} FOR UPDATE
      `;
          if (!locked || locked.deleted || locked.space_id !== spaceId) {
            throw new ScheduleRefused("notFound");
          }
          if (locked.status === "scheduled") {
            throw new ScheduleRefused("alreadyScheduled");
          }
          // The meeting and the host's calendar copy were timed in the zones
          // read before minting, so an edit to any of them since is refused.
          if (
            locked.time_zone !== poll.timeZone ||
            locked.display_time_zone !== poll.displayTimeZone ||
            locked.floating !== poll.floating
          ) {
            throw new ScheduleRefused("optionNotFound");
          }
          const unchangedOption = await tx.option.findFirst({
            where: {
              id: optionId,
              pollId: poll.id,
              startTime: option.startTime,
              duration: option.duration,
            },
            select: { id: true },
          });
          if (!unchangedOption) {
            throw new ScheduleRefused("optionNotFound");
          }

          const [participants, options] = await Promise.all([
            tx.participant.findMany({
              where: { pollId: poll.id },
              select: participantSelect,
            }),
            tx.option.findMany({
              where: { pollId: poll.id },
              select: { id: true },
            }),
          ]);

          // Who the caller chose to tell, recorded and sent on in the webhook
          // whether Rallly emails them or the space sends its own.
          const notifyParticipantIds = resolveNotifyParticipantIds({
            notify,
            participants,
          });
          if (!notifyParticipantIds) {
            throw new ScheduleRefused("unknownParticipants");
          }

          const { invites, notifyInviteUids } = buildInvites({
            participants,
            optionId,
            notifyParticipantIds,
            floating: poll.floating,
            displayTimeZone: poll.displayTimeZone,
            eventTimeZone,
          });
          const selectedInviteUids = sendsParticipantEmails({
            selfManagedParticipantEmails:
              lockedSpace.self_managed_participant_emails,
          })
            ? notifyInviteUids
            : [];

          // Spent once nothing can refuse the booking, so a refused attempt
          // costs no allowance, and before the queue is written, so it only
          // ever holds emails the budget allowed. The schedule goes ahead
          // either way; the host is told who was not emailed. A slow store
          // fails open, as a failing one does, so it cannot outlast the
          // transaction and cost the booking.
          const budget = await Effect.runPromiseWith(budgetContext)(
            chargeEmailBudget({
              ownerId: host.id,
              tier: resolveSpaceTier(space.tier),
              pollId: poll.id,
              kind: "scheduled_event_invite",
              recipients: selectedInviteUids.length,
            }).pipe(
              Effect.timeoutOrElse({
                duration: "2 seconds",
                orElse: () =>
                  Effect.succeed({
                    allowed: selectedInviteUids.length,
                    skipped: 0,
                  }),
              }),
            ),
          );

          const event = await tx.scheduledEvent.create({
            data: {
              id: eventId,
              uid,
              start: eventTimes.start,
              end: eventTimes.end,
              title: poll.title,
              description: poll.description,
              location: poll.location
                ? { provider: "custom", address: poll.location }
                : undefined,
              conferencing: conferencing ?? undefined,
              timeZone: eventTimes.timeZone,
              userId,
              spaceId,
              allDay: eventTimes.allDay,
              status: "confirmed",
              hideAttendees: locked.hide_participants,
              invites: {
                createMany: {
                  data: invites,
                },
              },
            },
          });

          await tx.poll.update({
            where: {
              id: poll.id,
            },
            data: {
              status: "scheduled",
              closedReason: null,
              scheduledEventId: event.id,
            },
          });

          await recordPollActivities(tx, [
            {
              pollId: poll.id,
              type: "poll_scheduled",
              userId,
              optionId,
              payload: {
                start: option.startTime.toISOString(),
                duration: option.duration,
                notifyParticipantIds,
              },
            },
          ]);
          // Queued with the event so the selection is kept even if the
          // request dies before anything is sent.
          await queueEmails(tx, {
            kind: "scheduled_event_invite",
            userId,
            batchId: event.id,
            subjectIds: selectedInviteUids.slice(0, budget.allowed),
          });
          scheduleWebhookDispatch({ pollId: poll.id });

          return { event, participants, options, notifyParticipantIds, budget };
        },
        // Past Prisma's 5 second default: room for both capped lock waits,
        // the reads and the budget's 2 second fallback.
        { timeout: 15_000 },
      ),
    ).pipe(
      Effect.map((booking) => ({ ok: true as const, ...booking })),
      Effect.catchTag("DatabaseError", (error) =>
        error.cause instanceof ScheduleRefused
          ? Effect.succeed({ ok: false as const, reason: error.cause.reason })
          : Effect.fail(error),
      ),
    );

    if (!committed.ok) {
      return committed;
    }

    const {
      event: scheduledEvent,
      participants,
      options,
      notifyParticipantIds,
      budget,
    } = committed;

    const attendees = participants.filter((p) =>
      p.votes.some((v) => v.optionId === optionId && v.type !== "no"),
    );

    const hostLocale = host.locale ?? undefined;

    const { date, time } = formatEventDateTime({
      start: scheduledEvent.start,
      end: scheduledEvent.end,
      allDay: scheduledEvent.allDay,
      timeZone: scheduledEvent.timeZone,
      locale: hostLocale,
      timeFormat: host.timeFormat,
    });

    const now = yield* Clock.currentTimeMillis;

    if (notifyOrganizer) {
      after(async () =>
        sendFinalizeHostEmail({
          to: host.email,
          locale: hostLocale,
          branding: await getInstanceBranding(),
          icalEvent: {
            filename: "invite.ics",
            method: "publish",
            content: hostIcsContent,
          },
          props: {
            name: host.name,
            pollUrl: absoluteUrl(`/polls/${poll.id}`),
            location: poll.location || undefined,
            conferencing: emailConferencing,
            title: poll.title,
            attendees: attendees.map((p) => p.name),
            invitedCount: budget.allowed,
            date,
            time,
          },
        }),
      );
    }

    scheduleQueuedEmailDelivery({ batchId: scheduledEvent.id });

    const hostEmail = host.email.trim().toLowerCase();
    track(
      { id: userId, isGuest: false },
      {
        event: "poll_schedule",
        properties: {
          source,
          notify_mode: notify.mode,
          notify_organizer: notifyOrganizer,
          attendee_count: attendees.length,
          days_since_created: Math.trunc(
            (now - poll.createdAt.getTime()) / 86_400_000,
          ),
          participant_count: participants.length,
          notify_budget_skipped_count: budget.skipped,
          ...summarizeNotifySelection({
            participants,
            optionId,
            notifyParticipantIds,
          }),
          ...getChosenOptionRank({
            options,
            participants,
            optionId,
          }),
          ...getFinalizeTiming({
            start: eventTimes.start,
            end: eventTimes.end,
            allDay: eventTimes.allDay,
            timeZone: eventTimes.timeZone,
            now: new Date(now),
          }),
          host_is_participant: participants.some(
            (p) =>
              p.userId === host.id ||
              p.email?.trim().toLowerCase() === hostEmail,
          ),
          conferencing_type: conferencing?.provider ?? "none",
          has_location: Boolean(poll.location),
        },
        groups: {
          poll: poll.id,
        },
      },
    );

    return {
      ok: true,
      scheduledEvent: {
        id: scheduledEvent.id,
        start: scheduledEvent.start,
        end: scheduledEvent.end,
        allDay: scheduledEvent.allDay,
        timeZone: scheduledEvent.timeZone,
      },
      notifyParticipantIds,
      skippedNotifications: budget.skipped,
      participantCount: participants.length,
    };
  },
  // A rejected provider call is not an outcome the caller renders: rethrown
  // as itself, as the Promise code threw it.
  Effect.catchTag("ConferencingRequestError", (error) =>
    Effect.die(error.cause),
  ),
);
