import "server-only";

import type { Prisma } from "@rallly/database";
import { sendFinalizeHostEmail } from "@rallly/emails/templates/finalized-host";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { generateAccessToken, nanoid } from "@rallly/utils/nanoid";
import { Clock, Data, Effect } from "effect";
import { after } from "next/server";
import { getInstanceBranding } from "@/emails/branding";
import { toEmailConferencing } from "@/emails/conferencing";
import { sendsParticipantEmail } from "@/emails/participants";
import { scheduleQueuedEmailDelivery } from "@/emails/queue";
import { recordPollActivities } from "@/features/activity/mutations";
import { resolveSpaceTier } from "@/features/billing/utils";
import { getCalendarDestination } from "@/features/calendars/entry/data";
import {
  createCalendarEntryAfterBooking,
  recordCalendarEntry,
} from "@/features/calendars/entry/mutations";
import type { CalendarEvents } from "@/features/calendars/entry/service";
import { scheduleCalendarErrorSync } from "@/features/calendars/mutations";
import { parsePollConferencing } from "@/features/conferencing/data";
import type {
  Conferencing,
  PollConferencing,
} from "@/features/conferencing/schema";
import type { ConferencingMeetingError } from "@/features/conferencing/service";
import { ConferencingMeetings } from "@/features/conferencing/service";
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
import type { ResultsVisibility } from "@/features/poll/schema";
import {
  getChosenOptionRank,
  getEventTimeZone,
  getFinalizeTiming,
  getResultsVisibility,
  summarizeNotifySelection,
} from "@/features/poll/utils";
import { formatEventDateTime } from "@/features/scheduled-event/utils";
import { lockMembership } from "@/features/space/member/mutations";
import type { SpaceTier } from "@/features/space/schema";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { anchorFloatingTime } from "@/lib/datetime/wall-time";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { fromPrisma, query, transaction, txQuery } from "@/lib/effect/db";
import { track } from "@/lib/posthog";
import { createIcsEvent } from "@/lib/utils/ics";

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

const mintConferencing = Effect.fnUntraced(function* ({
  conferencing,
  ...meeting
}: {
  userId: string;
  conferencing: PollConferencing | null;
  title: string;
  start: Date;
  end: Date;
  timeZone: string | null | undefined;
}) {
  if (!conferencing) {
    return null;
  }

  // A pasted link is already the stored shape; nothing to mint. A call named
  // without a link has nothing the event can carry.
  if (conferencing.provider === "custom") {
    const { uri, label } = conferencing;
    return uri
      ? ({ provider: "custom", uri, label } satisfies Conferencing)
      : null;
  }

  const meetings = yield* ConferencingMeetings;
  return yield* meetings.create({
    ...meeting,
    provider: conferencing.provider,
  });
});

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

/** Fails the booking's transaction, so nothing it wrote is kept. */
class ScheduleRefused extends Data.TaggedError("ScheduleRefused")<{
  reason:
    | "notFound"
    | "alreadyScheduled"
    | "optionNotFound"
    | "unknownParticipants";
}> {}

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
      /**
       * Whether the event was created in the owner's calendar. When it
       * failed, Rallly emailed the invites itself. While it is pending, a
       * scheduled run tries again and the invites wait for it. Null when the
       * owner has no calendar to create it in, or it was not to be added to
       * one.
       */
      calendarEvent: "created" | "failed" | "pending" | null;
    }
  | {
      ok: false;
      reason:
        | "notFound"
        | "optionNotFound"
        | "alreadyScheduled"
        | "unassigned"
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
 * participants unless the space sends its own participant emails. When the
 * poll owner has a calendar connected, the event is created there and the
 * calendar provider sends those invites instead. The selection is recorded
 * either way. The caller proves access to the poll;
 * `userId` is the member scheduling it.
 */
export const schedulePoll = Effect.fn("pollSchedule.schedulePoll")(
  function* ({
    pollId,
    optionId,
    userId,
    notify,
    showGuestList = false,
    calendarId,
    notifyOrganizer = true,
    spaceId: scopeSpaceId,
    source,
  }: {
    pollId: string;
    optionId: string;
    userId: string;
    notify: ScheduleNotify;
    /** Lets the guests see each other. A poll that hides its participants wins. */
    showGuestList?: boolean;
    /**
     * The owner's calendar to add the event to, null for none. Their default
     * when left out. Ignored unless the owner is the one booking.
     */
    calendarId?: string | null;
    /** Whether the organizer gets the "Date booked" email. API callers may opt out. */
    notifyOrganizer?: boolean;
    /** Restricts the poll to a space, for callers whose proof is the space (API keys). */
    spaceId?: AuthorizedSpaceId;
    source: "app" | "api";
  }): Effect.fn.Return<
    SchedulePollResult,
    DatabaseError | ConferencingMeetingError,
    Database | EmailBudgetStore | CalendarEvents | ConferencingMeetings
  > {
    const poll = yield* query((db) =>
      db.poll.findFirst({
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

    if (!spaceId || !space) {
      return yield* Effect.die(new Error(`Poll ${poll.id} has no space`));
    }

    // A second booking would mint a second meeting and orphan the first
    // event, so a poll is booked once. Checked before the option, so a repeat
    // request gets the conflict whatever option it names.
    if (poll.status === "scheduled") {
      return { ok: false, reason: "alreadyScheduled" };
    }

    // The meeting, the calendar entry and the emails all need an organizer.
    if (!host) {
      return { ok: false, reason: "unassigned" };
    }

    const option = yield* query((db) =>
      db.option.findFirst({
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

    // Only the owner chooses where the event goes. A booking by anyone else
    // uses the owner's default, whatever it names.
    const chosenCalendarId = userId === host.id ? calendarId : undefined;
    const availableCalendar = yield* fromPrisma(() =>
      getCalendarDestination({
        userId: host.id,
        calendarId: chosenCalendarId ?? undefined,
      }),
    );
    const calendarDestination =
      chosenCalendarId === null ? null : availableCalendar;
    // Disconnected since the page loaded, say. The booking goes ahead and
    // Rallly sends the invites, as when the provider refuses the event.
    const isCalendarUnavailable =
      typeof chosenCalendarId === "string" && !calendarDestination;

    // A floating time is read as the host's wall clock: the meeting and the
    // host's calendar copy must name the same instant, so both are anchored
    // in the host's zone. The stored event stays floating.
    const hostTimeZone = host.timeZone ?? calendarDestination?.timeZone ?? null;
    const hostAnchoredTimes =
      poll.floating && !eventTimes.allDay && hostTimeZone
        ? anchorFloatingTime({
            start: eventTimes.start,
            end: eventTimes.end,
            timeZone: hostTimeZone,
          })
        : undefined;
    const hostTimes = hostAnchoredTimes
      ? { ...hostAnchoredTimes, timeZone: hostTimeZone }
      : eventTimes;

    // The meeting is minted before anything is written: a failed provider
    // call leaves the poll open so the organizer can fix the connection and
    // try again, instead of an event going out without a link. The poll
    // owner's account hosts the meeting, whichever member books it.
    const conferencing = yield* mintConferencing({
      userId: host.id,
      conferencing: pollConferencing,
      title: poll.title,
      start: hostTimes.start,
      end: hostTimes.end,
      timeZone: hostTimes.timeZone,
    });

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

    const committed = yield* transaction(
      Effect.gen(function* () {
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
        yield* txQuery((tx) => tx.$executeRaw`SET LOCAL lock_timeout = '4s'`);

        // The host's calendar entry refers to them. Locked before the poll, as
        // when they delete their account, so the two can't deadlock.
        yield* txQuery(
          (tx) =>
            tx.$queryRaw`SELECT id FROM users WHERE id = ${host.id} FOR KEY SHARE`,
        );
        // The event is theirs, so they can't be leaving the space meanwhile.
        yield* lockMembership({ spaceId, userId }).pipe(
          Effect.catchTag("NotSpaceMemberError", () =>
            Effect.fail(new ScheduleRefused({ reason: "notFound" })),
          ),
        );

        // The space is locked before the poll, the order a space deletion
        // takes them in, so the two cannot deadlock. Its email setting is
        // read here too, so recipients follow the committed value.
        const [lockedSpace] = yield* txQuery(
          (tx) => tx.$queryRaw<
            { tier: SpaceTier; self_managed_participant_emails: boolean }[]
          >`
        SELECT tier, self_managed_participant_emails
        FROM spaces WHERE id = ${spaceId} FOR KEY SHARE
      `,
        );
        if (!lockedSpace) {
          return yield* new ScheduleRefused({ reason: "notFound" });
        }
        const [locked] = yield* txQuery(
          (tx) => tx.$queryRaw<
            {
              status: string;
              deleted: boolean;
              hide_participants: boolean;
              hide_scores: boolean;
              results_visibility: ResultsVisibility;
              time_zone: string | null;
              display_time_zone: string | null;
              floating: boolean;
              space_id: string | null;
              user_id: string | null;
            }[]
          >`
        SELECT status, deleted, hide_participants, hide_scores,
          results_visibility, time_zone, display_time_zone, floating, space_id,
          user_id
        FROM polls WHERE id = ${poll.id} FOR UPDATE
      `,
        );
        if (!locked || locked.deleted || locked.space_id !== spaceId) {
          return yield* new ScheduleRefused({ reason: "notFound" });
        }
        if (locked.status === "scheduled") {
          return yield* new ScheduleRefused({ reason: "alreadyScheduled" });
        }
        // The meeting and the host's calendar copy were timed in the zones
        // read before minting, so an edit to any of them since is refused.
        if (
          locked.time_zone !== poll.timeZone ||
          locked.display_time_zone !== poll.displayTimeZone ||
          locked.floating !== poll.floating ||
          // Handed to another member since: the meeting and the calendar are
          // the previous owner's.
          locked.user_id !== host.id
        ) {
          return yield* new ScheduleRefused({ reason: "optionNotFound" });
        }
        const unchangedOption = yield* txQuery((tx) =>
          tx.option.findFirst({
            where: {
              id: optionId,
              pollId: poll.id,
              startTime: option.startTime,
              duration: option.duration,
            },
            select: { id: true },
          }),
        );
        if (!unchangedOption) {
          return yield* new ScheduleRefused({ reason: "optionNotFound" });
        }

        const [participants, options] = yield* txQuery((tx) =>
          Promise.all([
            tx.participant.findMany({
              where: { pollId: poll.id },
              select: participantSelect,
            }),
            tx.option.findMany({
              where: { pollId: poll.id },
              select: { id: true },
            }),
          ]),
        );

        // Who the caller chose to tell, recorded and sent on in the webhook
        // whether Rallly emails them or the space sends its own.
        const notifyParticipantIds = resolveNotifyParticipantIds({
          notify,
          participants,
        });
        if (!notifyParticipantIds) {
          return yield* new ScheduleRefused({ reason: "unknownParticipants" });
        }

        const { invites, notifyInviteUids } = buildInvites({
          participants,
          optionId,
          notifyParticipantIds,
          floating: poll.floating,
          displayTimeZone: poll.displayTimeZone,
          eventTimeZone,
        });
        const selectedInviteUids = sendsParticipantEmail("event_invite", {
          tier: lockedSpace.tier,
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
        const budget = yield* chargeEmailBudget({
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
        );

        const guestInviteUids = selectedInviteUids.slice(0, budget.allowed);
        const guestInviteUidSet = new Set(guestInviteUids);
        const canShowGuestList =
          !locked.hide_participants &&
          getResultsVisibility({
            hideScores: locked.hide_scores,
            resultsVisibility: locked.results_visibility,
          }) !== "never";
        const showsGuestList = showGuestList && canShowGuestList;

        const event = yield* txQuery((tx) =>
          tx.scheduledEvent.create({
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
              pollId: poll.id,
              allDay: eventTimes.allDay,
              status: "confirmed",
              hideAttendees: !showsGuestList,
              invites: {
                createMany: {
                  data: invites.map((invite) => ({
                    ...invite,
                    onGuestList: guestInviteUidSet.has(invite.uid),
                  })),
                },
              },
            },
          }),
        );

        yield* txQuery((tx) =>
          tx.poll.update({
            where: {
              id: poll.id,
            },
            data: {
              status: "scheduled",
              closedReason: null,
              scheduledEventId: event.id,
            },
          }),
        );

        yield* recordPollActivities([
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
        // Recorded or queued with the event so the selection is kept even if
        // the request dies before anything is sent. The calendar provider
        // sends the invites of an event it holds; if it can't create one,
        // `createCalendarEntry` queues Rallly's.
        if (calendarDestination) {
          yield* recordCalendarEntry({
            scheduledEventId: event.id,
            userId: host.id,
            timeZone: hostTimeZone,
            showGuestList: showsGuestList,
            destination: calendarDestination,
          });
        } else {
          yield* queueEmails({
            kind: "scheduled_event_invite",
            userId,
            batchId: event.id,
            subjectIds: guestInviteUids,
          });
        }

        return {
          event,
          participants,
          options,
          notifyParticipantIds,
          budget,
          guestListAvailable:
            calendarDestination !== null &&
            canShowGuestList &&
            guestInviteUids.length >= 2,
        };
      }),
      // Past Prisma's 5 second default: room for both capped lock waits,
      // the reads and the budget's 2 second fallback.
      { timeout: 15_000 },
    ).pipe(
      Effect.map((booking) => ({ ok: true as const, ...booking })),
      Effect.catchTag("ScheduleRefused", ({ reason }) =>
        Effect.succeed({ ok: false as const, reason }),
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
      guestListAvailable,
    } = committed;

    // Waited for, so the dialog and the host's email can say what happened.
    const calendarEntry = calendarDestination
      ? yield* createCalendarEntryAfterBooking({
          scheduledEventId: scheduledEvent.id,
        })
      : null;

    if (
      calendarDestination &&
      calendarEntry?.status === "failed" &&
      calendarEntry.reason === "refused"
    ) {
      yield* scheduleCalendarErrorSync({
        userId: host.id,
        connectionIds: [calendarDestination.connectionId],
      });
    }

    const calendarEvent = isCalendarUnavailable
      ? "failed"
      : calendarEntry && calendarEntry.status !== "none"
        ? calendarEntry.status
        : null;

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
          // The host already has the event in the calendar it was created in.
          icalEvent:
            calendarEntry?.status === "created"
              ? undefined
              : {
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
            invitedCount:
              calendarEntry?.status === "created"
                ? calendarEntry.guestCount
                : budget.allowed,
            calendarEvent:
              calendarEvent === "created" || calendarEvent === "failed"
                ? calendarEvent
                : undefined,
            date,
            time,
          },
        }),
      );
    }

    scheduleWebhookDispatch({ pollId: poll.id });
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
          guest_list_available: guestListAvailable,
          guest_list_shown: guestListAvailable && !scheduledEvent.hideAttendees,
          calendar_event: isCalendarUnavailable
            ? "failed"
            : availableCalendar && !calendarDestination
              ? "not_added"
              : (calendarEntry?.status ?? "not_connected"),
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
      calendarEvent,
    };
  },
  Effect.catchTag("ConferencingMeetingError", ({ provider, reason }) =>
    Effect.sync((): SchedulePollResult => {
      const code = conferencingFailureCodes[reason];
      return {
        ok: false,
        reason: "conferencingFailed",
        code,
        message: `${conferencingProviderLabels[provider]} meeting could not be created (${code})`,
      };
    }),
  ),
);
