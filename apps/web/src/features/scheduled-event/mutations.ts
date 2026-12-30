import "server-only";

import type { ScheduledEventInviteStatus } from "@rallly/database";
import { Prisma } from "@rallly/database";
import { sendEventCanceledEmail } from "@rallly/emails/templates/event-canceled";
import { sendFinalizeParticipantEmail } from "@rallly/emails/templates/finalized-participant";
import { shareUrl } from "@rallly/utils/absolute-url";
import { generateAccessToken, nanoid } from "@rallly/utils/nanoid";
import { Clock, Effect } from "effect";
import type { ParticipationStatus } from "ics";
import { updateTag } from "next/cache";
import { after } from "next/server";
import { getInstanceBranding, getSpaceBranding } from "@/emails/branding";
import { toEmailConferencing } from "@/emails/conferencing";
import { sendsParticipantEmail } from "@/emails/participants";
import {
  removeCalendarEntryAfterCancel,
  requestCalendarEntryRemoval,
} from "@/features/calendars/entry/mutations";
import { parseConferencing } from "@/features/conferencing/data";
import { getConferencingUri } from "@/features/conferencing/utils";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import { parseLocation } from "@/features/location/data";
import { formatLocationText } from "@/features/location/utils";
import { scheduledEventTag } from "@/features/scheduled-event/constants";
import { query, transaction, txQuery } from "@/lib/effect/db";
import { createIcsEvent } from "@/lib/utils/ics";
import { getInviteEmailData } from "./data";
import type { RegistrationRefusal } from "./utils";
import { formatEventDateTime, getRegistrationRefusal } from "./utils";

/**
 * Registers someone, unless the event is closed or full. The event row is
 * locked first, so registrations for the last space take turns and a host
 * closing the event or lowering the limit can't land in between.
 *
 * A refusal is an outcome the page renders, so it is the return value, not
 * an error.
 */
export const createRsvp = Effect.fn("scheduledEvent.createRsvp")(function* ({
  eventId,
  name,
  email,
  status,
  inviteeId,
  locale,
  timeZone,
}: {
  eventId: string;
  name: string;
  email: string;
  status: Extract<ScheduledEventInviteStatus, "accepted" | "declined">;
  // Links the registration to a user account when the registrant is logged in.
  inviteeId?: string;
  // Captured at registration time so later emails (confirmation, cancellation)
  // can render in the invitee's language and zone.
  locale?: string;
  timeZone?: string;
}) {
  // The unique (scheduledEventId, inviteeEmail) index makes this atomic: a
  // concurrent duplicate fails with P2002 instead of racing past a prior
  // existence check.
  const result: RsvpResult = yield* transaction(
    Effect.gen(function* () {
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM scheduled_events WHERE id = ${eventId} FOR UPDATE`,
      );

      // Separate statements, so they see what committed while this one
      // waited for the lock.
      const event = yield* txQuery((tx) =>
        tx.scheduledEvent.findUnique({
          where: { id: eventId },
          select: {
            status: true,
            start: true,
            end: true,
            allDay: true,
            timeZone: true,
            deletedAt: true,
            capacity: true,
            registrationOpen: true,
          },
        }),
      );
      const acceptedCount = yield* txQuery((tx) =>
        tx.scheduledEventInvite.count({
          where: { scheduledEventId: eventId, status: "accepted" },
        }),
      );
      const reason = getRegistrationRefusal({
        event,
        acceptedCount,
        // Read after the lock wait, so the start cutoff is checked against
        // the time the registration actually lands.
        now: new Date(yield* Clock.currentTimeMillis),
      });
      if (reason) {
        return { ok: false as const, reason };
      }

      const invite = yield* txQuery((tx) =>
        tx.scheduledEventInvite.create({
          data: {
            uid: nanoid(),
            token: generateAccessToken(),
            scheduledEventId: eventId,
            inviteeName: name,
            inviteeEmail: email,
            inviteeId,
            inviteeLocale: locale,
            inviteeTimeZone: timeZone,
            status,
          },
          select: { uid: true },
        }),
      );
      return { ok: true as const, inviteUid: invite.uid };
    }),
    { timeout: 10_000 },
  ).pipe(
    Effect.catchIf(
      (error) =>
        error.cause instanceof Prisma.PrismaClientKnownRequestError &&
        error.cause.code === "P2002",
      () =>
        Effect.succeed<RsvpResult>({ ok: false, reason: "already_responded" }),
    ),
  );

  if (result.ok) {
    updateTag(scheduledEventTag(eventId));
  }

  return result;
});

type RsvpResult =
  | { ok: true; inviteUid: string }
  | { ok: false; reason: RegistrationRefusal | "already_responded" };

export const cancelRsvp = Effect.fn("scheduledEvent.cancelRsvp")(function* ({
  inviteUid,
}: {
  inviteUid: string;
}) {
  const invite = yield* query((db) =>
    db.scheduledEventInvite.findUnique({
      where: { uid: inviteUid },
      select: { id: true, scheduledEventId: true },
    }),
  );

  if (!invite) {
    return { ok: false, reason: "not_found" } as const;
  }

  yield* query((db) =>
    db.scheduledEventInvite.delete({ where: { id: invite.id } }),
  );

  updateTag(scheduledEventTag(invite.scheduledEventId));

  return { ok: true } as const;
});

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

// The invitee's vote on the booked option, recorded on the invite when the
// poll was finalized. Pending means they never voted on it.
const voteByInviteStatus = {
  accepted: "yes",
  tentative: "ifNeedBe",
  declined: "no",
  pending: undefined,
} as const satisfies Record<ScheduledEventInviteStatus, string | undefined>;

const partstatByInviteStatus = {
  accepted: "ACCEPTED",
  tentative: "TENTATIVE",
  declined: "DECLINED",
  pending: "NEEDS-ACTION",
} as const satisfies Record<ScheduledEventInviteStatus, ParticipationStatus>;

/**
 * The queue handler for `scheduled_event_invite`: tells one invitee their
 * event is booked, built from the invite (the subject, by uid) and its event
 * as they are now. A canceled or deleted event, or a poll owner banned since
 * the booking, skips the email.
 */
export const sendScheduledEventInviteEmail = Effect.fn(
  "scheduledEvent.sendScheduledEventInviteEmail",
)(function* ({ subjectId }: { id: string; subjectId: string }) {
  const invite = yield* Effect.tryPromise({
    try: () => getInviteEmailData({ uid: subjectId }),
    catch: failWith("Failed to load the invite"),
  });
  const event = invite?.scheduledEvent;
  const poll = event?.polls[0];
  const host = poll?.user ?? event?.space.owner;
  if (!invite || !event || !poll || !host) {
    return yield* new QueuedEmailSkipped({ reason: "Invite no longer exists" });
  }
  if (event.deletedAt || event.status === "canceled") {
    return yield* new QueuedEmailSkipped({ reason: "Event was canceled" });
  }
  if (host.banned) {
    return yield* new QueuedEmailSkipped({ reason: "Event host is banned" });
  }
  if (!sendsParticipantEmail("event_invite", event.space)) {
    return yield* new QueuedEmailSkipped({
      reason: "Space sends its own participant emails",
    });
  }

  const location = parseLocation(event.location, {
    scheduledEventId: event.id,
  });
  const conferencing = parseConferencing(event.conferencing, {
    scheduledEventId: event.id,
  });
  const locationText = location ? formatLocationText(location) : undefined;
  const conferencingUri = conferencing
    ? getConferencingUri(conferencing)
    : undefined;

  // The same event the host's confirmation carries: one UID, one organizer,
  // so every copy lands as the same calendar entry.
  const ics = createIcsEvent({
    uid: event.uid,
    sequence: event.sequence,
    title: event.title,
    location: locationText || conferencingUri,
    description:
      [event.description, conferencingUri].filter(Boolean).join("\n\n") ||
      undefined,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone ?? undefined,
    recipientTimeZone: invite.inviteeTimeZone,
    organizer: { name: host.name, email: host.email },
    // RFC 5546 requires the recipient as ATTENDEE on a REQUEST.
    attendees: [
      {
        name: invite.inviteeName,
        email: invite.inviteeEmail,
        partstat: partstatByInviteStatus[invite.status],
      },
    ],
  });
  if (ics.error || !ics.value) {
    return yield* new QueuedEmailFailed({
      message: ics.error?.message ?? "Failed to generate ics",
    });
  }
  const icsContent = ics.value;

  const locale = invite.inviteeLocale ?? undefined;
  const { date, time } = formatEventDateTime({
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone,
    inviteeTimeZone: invite.inviteeTimeZone,
    locale,
  });
  const branding = yield* Effect.tryPromise({
    try: () => getSpaceBranding(event.space),
    catch: failWith("Failed to load branding"),
  });

  // The mailer logs and swallows transport failures, so its result is what
  // tells a sent email from a failed one. A render error throws.
  const sent = yield* Effect.tryPromise({
    try: () =>
      sendFinalizeParticipantEmail({
        to: invite.inviteeEmail,
        locale,
        branding,
        icalEvent: {
          filename: "invite.ics",
          method: "request",
          content: icsContent,
        },
        props: {
          pollUrl: shareUrl(`/invite/${poll.id}`),
          title: event.title,
          hostName: host.name,
          location: locationText,
          conferencing: conferencing
            ? toEmailConferencing(conferencing)
            : undefined,
          date,
          time,
          vote: voteByInviteStatus[invite.status],
        },
      }),
    catch: (cause) =>
      new QueuedEmailFailed({
        message:
          cause instanceof Error ? cause.message : "Email failed to render",
      }),
  });
  if (!sent) {
    return yield* new QueuedEmailFailed({
      message: "Transport rejected the email",
    });
  }
});

/**
 * Cancels the event once: a repeat call finds it already canceled, changes
 * nothing and sends nothing. The same goes for an event that has changed hands
 * since the caller checked `hostId`. The attendees are emailed.
 */
export const cancelScheduledEvent = Effect.fn(
  "scheduledEvent.cancelScheduledEvent",
)(function* ({
  eventId,
  hostId,
  organizer,
}: {
  eventId: string;
  /** Null for an event nobody is assigned to. */
  hostId: string | null;
  organizer: { name: string; email: string };
}) {
  // Atomically update only if not already canceled to ensure idempotency
  const canceled = yield* transaction(
    Effect.gen(function* () {
      const { count } = yield* txQuery((tx) =>
        tx.scheduledEvent.updateMany({
          where: {
            id: eventId,
            userId: hostId,
            status: { not: "canceled" },
          },
          data: {
            status: "canceled",
            sequence: { increment: 1 },
          },
        }),
      );
      if (count === 0) {
        return false;
      }
      yield* requestCalendarEntryRemoval({
        scheduledEventIds: [eventId],
      });
      return true;
    }),
  );

  if (!canceled) {
    return;
  }

  updateTag(scheduledEventTag(eventId));

  yield* removeCalendarEntryAfterCancel({ scheduledEventId: eventId });

  yield* sendScheduledEventCanceledEmails({ eventId, organizer });
});

/**
 * Tells every attendee who hasn't declined that the event is canceled, once
 * the response is out. Call after the cancellation has committed: the email
 * carries the event as it is now, with the bumped sequence. Guests the host's
 * calendar provider invited hear from that provider instead: Rallly never sent
 * them an event to cancel.
 */
export const sendScheduledEventCanceledEmails = Effect.fn(
  "scheduledEvent.sendScheduledEventCanceledEmails",
)(function* ({
  eventId,
  organizer,
}: {
  eventId: string;
  organizer: { name: string; email: string };
}) {
  const event = yield* query((db) =>
    db.scheduledEvent.findUniqueOrThrow({
      where: { id: eventId },
      include: {
        invites: true,
        calendarEntry: { select: { failureReason: true } },
        space: { select: { tier: true, selfManagedParticipantEmails: true } },
      },
    }),
  );
  if (!sendsParticipantEmail("event_cancellation", event.space)) {
    return;
  }

  const location = parseLocation(event.location, {
    scheduledEventId: event.id,
  });
  const conferencing = parseConferencing(event.conferencing, {
    scheduledEventId: event.id,
  });
  const locationText = location ? formatLocationText(location) : undefined;
  const conferencingUri = conferencing
    ? getConferencingUri(conferencing)
    : undefined;

  // One copy per recipient, naming only that recipient: a shared copy would
  // show every attendee's address to the others.
  const getIcsContent = (invite: (typeof event.invites)[number]) => {
    const ics = createIcsEvent({
      uid: event.uid,
      sequence: event.sequence,
      title: event.title,
      description:
        [event.description, conferencingUri].filter(Boolean).join("\n\n") ||
        undefined,
      location: locationText ?? conferencingUri,
      start: event.start,
      end: event.end,
      allDay: event.allDay,
      timeZone: event.timeZone ?? undefined,
      recipientTimeZone: invite.inviteeTimeZone,
      organizer,
      attendees: [{ name: invite.inviteeName, email: invite.inviteeEmail }],
      method: "cancel",
      status: "CANCELLED",
    });
    if (ics.error || !ics.value) {
      throw new Error(
        `Failed to generate cancellation ICS: ${ics.error?.message ?? "empty"}`,
      );
    }
    return ics.value;
  };

  const invitedByCalendar =
    event.calendarEntry !== null && event.calendarEntry.failureReason === null;

  // Every attachment is built before any email is scheduled, so a failure
  // sends none. A failure is a defect: no caller branches on it, and
  // `runEffect` rethrows it as the Error the Promise version threw.
  const recipients = yield* Effect.sync(() =>
    event.invites
      .filter(
        (invite) =>
          invite.status !== "declined" &&
          !(invitedByCalendar && invite.onGuestList),
      )
      .map((invite) => ({
        invite,
        icsContent: getIcsContent(invite),
      })),
  );

  for (const { invite, icsContent } of recipients) {
    const { date, time } = formatEventDateTime({
      start: event.start,
      end: event.end,
      allDay: event.allDay,
      timeZone: event.timeZone,
      inviteeTimeZone: invite.inviteeTimeZone,
      locale: invite.inviteeLocale ?? undefined,
    });

    after(async () =>
      sendEventCanceledEmail({
        to: invite.inviteeEmail,
        locale: invite.inviteeLocale ?? undefined,
        branding: await getInstanceBranding(),
        icalEvent: {
          filename: "cancel.ics",
          method: "cancel",
          content: icsContent,
        },
        props: {
          title: event.title,
          hostName: organizer.name,
          date,
          time,
          location: locationText,
          // The meeting may no longer exist, so its link is dropped.
          conferencing: conferencing
            ? { ...toEmailConferencing(conferencing), url: undefined }
            : undefined,
        },
      }),
    );
  }
});
