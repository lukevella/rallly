import "server-only";

import { sendCalendarEventNotRemovedEmail } from "@rallly/emails/templates/calendar-event-not-removed";
import { createLogger } from "@rallly/logger";
import { shareUrl } from "@rallly/utils/absolute-url";
import { Cause, Clock, Effect } from "effect";
import { getInstanceBranding, getSpaceBranding } from "@/emails/branding";
import { sendsParticipantEmail } from "@/emails/participants";
import type { CalendarRequestFailure } from "@/features/calendars/types";
import { parseConferencing } from "@/features/conferencing/data";
import { getConferencingUri } from "@/features/conferencing/utils";
import { queueEmails } from "@/features/email-queue/mutations";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import { parseLocation } from "@/features/location/data";
import { formatLocationText } from "@/features/location/utils";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { fromPrisma, query, transaction, txQuery } from "@/lib/effect/db";
import {
  CALENDAR_ENTRY_BATCH_SIZE,
  CALENDAR_ENTRY_CLAIM_TIMEOUT_MS,
  CALENDAR_ENTRY_CONCURRENCY,
} from "./constants";
import {
  getCalendarEntryForCreate,
  getCalendarEntryForEmail,
  listDueCalendarEntries,
} from "./data";
import {
  AllowCalendarEventCreation,
  CalendarEvents,
  CalendarRequestError,
} from "./service";
import {
  buildCalendarEventInput,
  getNextRemovalAttemptAt,
  getProviderEventId,
} from "./utils";

const logger = createLogger("calendars/entry");

/**
 * Records, with the booking, that its event belongs in the host's calendar.
 * `createCalendarEntry` then creates it there. Until it has, a scheduled run
 * picks up an entry whose server stopped in between, so the guests always
 * hear from the calendar provider or from Rallly.
 */
export const recordCalendarEntry = Effect.fn(
  "calendars.entry.recordCalendarEntry",
)(function* ({
  scheduledEventId,
  userId,
  timeZone,
  showGuestList,
  destination,
}: {
  scheduledEventId: string;
  /** The host, whose calendar it is. */
  userId: string;
  /** Where a floating time was anchored for the booking's meeting. */
  timeZone: string | null;
  /** Whether the host chose to let the guests see each other. */
  showGuestList: boolean;
  destination: {
    provider: string;
    providerAccountId: string;
    providerCalendarId: string;
  };
}) {
  const now = new Date(yield* Clock.currentTimeMillis);
  yield* txQuery((tx) =>
    tx.calendarEntry.create({
      data: {
        scheduledEventId,
        userId,
        timeZone,
        showGuestList,
        provider: destination.provider,
        providerAccountId: destination.providerAccountId,
        providerCalendarId: destination.providerCalendarId,
        providerEventId: getProviderEventId(scheduledEventId),
        // The booking itself makes the first attempt.
        claimedAt: now,
      },
    }),
  );
});

export type CreateCalendarEntryResult =
  | {
      status: "created";
      /** Guests the provider invited. */
      guestCount: number;
    }
  | { status: "failed"; reason: CalendarRequestFailure }
  /** Nothing to do: the event was canceled, or its entry already settled. */
  | { status: "none" };

/**
 * Creates the event in the host's calendar, which invites the guests. When
 * that fails, Rallly's own invites are queued instead, with the event as
 * their batch.
 */
export const createCalendarEntry = Effect.fn(
  "calendars.entry.createCalendarEntry",
)(function* ({
  scheduledEventId,
  isRepeat = false,
}: {
  scheduledEventId: string;
  /** An earlier run was cut off, so its request may have gone through. */
  isRepeat?: boolean;
}): Effect.fn.Return<
  CreateCalendarEntryResult,
  DatabaseError,
  Database | CalendarEvents
> {
  const entry = yield* fromPrisma(() =>
    getCalendarEntryForCreate(scheduledEventId),
  );
  if (!entry || entry.status !== "pending") {
    return { status: "none" };
  }
  const { scheduledEvent: event } = entry;
  const poll = event.polls[0];
  const calendarEvents = yield* CalendarEvents;
  const allowsCreation = yield* AllowCalendarEventCreation;
  // Any request without an answer may have created the event, whatever a
  // later one is told.
  let mayExist = isRepeat;
  // As when Rallly's own queued invites go out: both can have changed since
  // the booking.
  const guests =
    entry.user.banned || !sendsParticipantEmail("event_invite", event.space)
      ? []
      : event.invites;

  // Handed to another member since the booking, whose calendar this isn't.
  const hasNewOwner = poll !== undefined && poll.userId !== entry.userId;

  const outcome = yield* Effect.gen(function* () {
    if (
      event.status === "canceled" ||
      hasNewOwner ||
      !allowsCreation(entry.user.email)
    ) {
      return yield* new CalendarRequestError({ reason: "refused" });
    }
    const branding = yield* Effect.promise(() => getSpaceBranding(event.space));
    const location = parseLocation(event.location, { scheduledEventId });
    const conferencing = parseConferencing(event.conferencing, {
      scheduledEventId,
    });
    const input = buildCalendarEventInput({
      event,
      locationText: location ? formatLocationText(location) : undefined,
      conferencingUri: conferencing
        ? getConferencingUri(conferencing)
        : undefined,
      pollUrl:
        poll && !branding.hideAttribution
          ? shareUrl(`/invite/${poll.id}`)
          : undefined,
      guests: guests.map((invite) => ({
        name: invite.inviteeName,
        email: invite.inviteeEmail,
      })),
      organizerEmail: entry.organizerEmail,
      fallbackTimeZone: entry.timeZone ?? "UTC",
      showGuestList: entry.showGuestList,
    });
    const { url } = yield* calendarEvents
      .create({
        target: {
          userId: entry.userId,
          provider: entry.provider,
          providerAccountId: entry.providerAccountId,
          calendarId: entry.providerCalendarId,
        },
        event: input,
      })
      .pipe(
        Effect.tapError(({ reason }) =>
          Effect.sync(() => {
            mayExist ||= reason === "unreachable";
          }),
        ),
        Effect.retry({
          times: 1,
          while: (error) => error.reason === "unreachable",
        }),
      );
    return { ok: true as const, url, guestCount: input.guests.length };
  }).pipe(
    // Bad stored data must not leave the guests without an invite.
    Effect.catchDefect((defect) => {
      logger.error(
        { err: defect, scheduledEventId },
        "Calendar event could not be built",
      );
      return Effect.fail(new CalendarRequestError({ reason: "refused" }));
    }),
    Effect.catchTag("CalendarRequestError", ({ reason }) =>
      Effect.succeed({ ok: false as const, reason }),
    ),
  );

  if (outcome.ok) {
    const { count } = yield* query((db) =>
      db.calendarEntry.updateMany({
        where: { scheduledEventId, status: "pending" },
        data: { status: "created", url: outcome.url, claimedAt: null },
      }),
    );
    if (count > 0) {
      return {
        status: "created",
        guestCount: outcome.guestCount,
      };
    }
    yield* removeLateCalendarEntry({ scheduledEventId, url: outcome.url });
    return { status: "none" };
  }

  // Rallly's invites go out now, so an event that may exist all the same is
  // removed, quietly, to leave each guest one entry.
  const now = new Date(yield* Clock.currentTimeMillis);
  const recorded = yield* transaction(
    Effect.gen(function* () {
      const { count } = yield* txQuery((tx) =>
        tx.calendarEntry.updateMany({
          where: { scheduledEventId, status: "pending" },
          data: {
            status: mayExist ? "removing" : "failed",
            failureReason: outcome.reason,
            claimedAt: null,
            notifyGuests: false,
            nextAttemptAt: mayExist
              ? getNextRemovalAttemptAt({ attempts: 1, now })
              : null,
          },
        }),
      );
      if (count === 0) {
        return false;
      }
      yield* queueEmails({
        kind: "scheduled_event_invite",
        userId: event.userId ?? event.space.ownerId,
        batchId: scheduledEventId,
        subjectIds: event.invites.map((invite) => invite.uid),
      });
      return true;
    }),
  );
  if (!recorded) {
    if (mayExist) {
      yield* removeLateCalendarEntry({ scheduledEventId, url: null });
    }
    return { status: "none" };
  }
  return {
    status: "failed",
    reason: outcome.reason,
  };
});

/**
 * The entry was canceled, or given up on by another run, while the request to
 * create its event was in flight. A removal may have run before there was
 * anything to remove, so it runs again.
 */
const removeLateCalendarEntry = Effect.fnUntraced(function* ({
  scheduledEventId,
  url,
}: {
  scheduledEventId: string;
  url: string | null;
}) {
  const now = new Date(yield* Clock.currentTimeMillis);
  yield* query((db) =>
    db.calendarEntry.updateMany({
      where: {
        scheduledEventId,
        status: { in: ["failed", "removing", "removed", "remove_failed"] },
      },
      data: {
        status: "removing",
        attempts: 0,
        nextAttemptAt: now,
        claimedAt: null,
        ...(url ? { url } : {}),
      },
    }),
  );
  yield* removeCalendarEntry({ scheduledEventId });
});

/**
 * Marks the calendar entries of canceled events for removal, inside the
 * transaction that cancels them. `removeCalendarEntry` then removes one at
 * once; the scheduled run removes the rest.
 */
export const requestCalendarEntryRemoval = Effect.fn(
  "calendars.entry.requestCalendarEntryRemoval",
)(function* ({
  scheduledEventIds,
  notifyGuests,
}: {
  scheduledEventIds: string[];
  /** Whether the calendar provider tells the guests. */
  notifyGuests: boolean;
}) {
  const now = new Date(yield* Clock.currentTimeMillis);
  const removal = {
    status: "removing",
    notifyGuests,
    attempts: 0,
    claimedAt: null,
  } as const;
  // The request that creates a pending event may still be in flight, so a
  // removal now could find nothing. A create that finishes removes the event
  // itself; this one is for a create that is cut off.
  yield* txQuery((tx) =>
    tx.calendarEntry.updateMany({
      where: {
        scheduledEventId: { in: scheduledEventIds },
        status: "pending",
      },
      data: {
        ...removal,
        nextAttemptAt: new Date(
          now.getTime() + CALENDAR_ENTRY_CLAIM_TIMEOUT_MS,
        ),
      },
    }),
  );
  yield* txQuery((tx) =>
    tx.calendarEntry.updateMany({
      where: {
        scheduledEventId: { in: scheduledEventIds },
        status: "created",
      },
      data: { ...removal, nextAttemptAt: now },
    }),
  );
});

export type RemoveCalendarEntryResult =
  | "removed"
  /** The provider can't be reached. A scheduled run tries again. */
  | "retrying"
  /** The host has to delete the event, and is emailed about it. */
  | "failed"
  /** There is nothing to remove, or another run is removing it. */
  | "none";

/** Makes one try at an entry marked for removal, if it is due. */
export const removeCalendarEntry = Effect.fn(
  "calendars.entry.removeCalendarEntry",
)(function* ({
  scheduledEventId,
}: {
  scheduledEventId: string;
}): Effect.fn.Return<
  RemoveCalendarEntryResult,
  DatabaseError,
  Database | CalendarEvents
> {
  const now = new Date(yield* Clock.currentTimeMillis);
  const claimed = yield* query((db) =>
    db.calendarEntry.updateMany({
      where: {
        scheduledEventId,
        status: "removing",
        nextAttemptAt: { lte: now },
        ...unclaimedWhere(now),
      },
      data: { claimedAt: now, attempts: { increment: 1 } },
    }),
  );
  if (claimed.count === 0) {
    return "none";
  }
  const entry = yield* query((db) =>
    db.calendarEntry.findUniqueOrThrow({
      where: { scheduledEventId },
      include: {
        scheduledEvent: {
          select: {
            space: {
              select: { tier: true, selfManagedParticipantEmails: true },
            },
          },
        },
      },
    }),
  );
  // The space may have taken over its participant emails since.
  const notifyGuests =
    entry.notifyGuests &&
    sendsParticipantEmail("event_cancellation", entry.scheduledEvent.space);
  // Holds only while this claim does: a create that finished late starts the
  // removal over, and its outcome is then the one that counts.
  const claim = { id: entry.id, status: "removing", claimedAt: now } as const;

  const calendarEvents = yield* CalendarEvents;
  const failure = yield* calendarEvents
    .remove({
      target: {
        userId: entry.userId,
        provider: entry.provider,
        providerAccountId: entry.providerAccountId,
        calendarId: entry.providerCalendarId,
      },
      eventId: entry.providerEventId,
      notifyGuests,
    })
    .pipe(
      Effect.as(null),
      Effect.catchTag("CalendarRequestError", ({ reason }) =>
        Effect.succeed(reason),
      ),
    );

  if (!failure) {
    yield* query((db) =>
      db.calendarEntry.updateMany({
        where: claim,
        data: { status: "removed", claimedAt: null },
      }),
    );
    return "removed";
  }

  const nextAttemptAt =
    failure === "unreachable"
      ? getNextRemovalAttemptAt({ attempts: entry.attempts, now })
      : null;
  if (nextAttemptAt) {
    yield* query((db) =>
      db.calendarEntry.updateMany({
        where: claim,
        data: { nextAttemptAt, claimedAt: null },
      }),
    );
    return "retrying";
  }

  // Without a link the event was never confirmed to exist, so there is
  // nothing to ask the host to delete.
  const askHost = entry.url !== null;
  yield* transaction(
    Effect.gen(function* () {
      const { count } = yield* txQuery((tx) =>
        tx.calendarEntry.updateMany({
          where: claim,
          data: { status: "remove_failed", claimedAt: null, notifyGuests },
        }),
      );
      if (count > 0 && askHost) {
        yield* queueEmails({
          kind: "calendar_event_not_removed",
          userId: entry.userId,
          batchId: entry.id,
          subjectIds: [entry.id],
        });
      }
    }),
  );
  return askHost ? "failed" : "none";
});

/**
 * `createCalendarEntry` right after a booking commits. The booking stands
 * whatever happens here, so an unexpected failure is logged and reported as
 * pending: the scheduled run finishes the entry.
 */
export const createCalendarEntryAfterBooking = Effect.fn(
  "calendars.entry.createCalendarEntryAfterBooking",
)(function* ({ scheduledEventId }: { scheduledEventId: string }) {
  return yield* createCalendarEntry({ scheduledEventId }).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        logger.error(
          { err: Cause.squash(cause), scheduledEventId },
          "Failed to create a calendar entry after booking",
        );
        return { status: "pending" as const };
      }),
    ),
  );
});

/**
 * `removeCalendarEntry` right after a cancellation commits, with the same
 * guarantee: the event stays canceled and the scheduled run tries again.
 */
export const removeCalendarEntryAfterCancel = Effect.fn(
  "calendars.entry.removeCalendarEntryAfterCancel",
)(function* ({ scheduledEventId }: { scheduledEventId: string }) {
  return yield* removeCalendarEntry({ scheduledEventId }).pipe(
    Effect.catchCause((cause) =>
      Effect.sync((): RemoveCalendarEntryResult => {
        logger.error(
          { err: Cause.squash(cause), scheduledEventId },
          "Failed to remove a calendar entry after cancellation",
        );
        return "retrying";
      }),
    ),
  );
});

function unclaimedWhere(now: Date) {
  return {
    OR: [
      { claimedAt: null },
      {
        claimedAt: {
          lt: new Date(now.getTime() - CALENDAR_ENTRY_CLAIM_TIMEOUT_MS),
        },
      },
    ],
  };
}

/**
 * The scheduled run: finishes creates that were cut off and makes the
 * removals that are due. An entry that fails is logged and left for the next
 * run, so it cannot hold up the others.
 */
export const syncCalendarEntries = Effect.fn(
  "calendars.entry.syncCalendarEntries",
)(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const entries = yield* fromPrisma(() =>
    listDueCalendarEntries({ now, limit: CALENDAR_ENTRY_BATCH_SIZE }),
  );
  yield* Effect.forEach(
    entries,
    ({ scheduledEventId, status }) =>
      Effect.gen(function* () {
        if (status === "removing") {
          yield* removeCalendarEntry({ scheduledEventId });
          return;
        }
        const { count } = yield* query((db) =>
          db.calendarEntry.updateMany({
            where: {
              scheduledEventId,
              status: "pending",
              ...unclaimedWhere(now),
            },
            data: { claimedAt: now },
          }),
        );
        if (count > 0) {
          yield* createCalendarEntry({ scheduledEventId, isRepeat: true });
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() =>
            logger.error(
              { err: Cause.squash(cause), scheduledEventId },
              "Failed to sync a calendar entry",
            ),
          ),
        ),
      ),
    { concurrency: CALENDAR_ENTRY_CONCURRENCY, discard: true },
  );
  return { attempted: entries.length };
});

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

/**
 * The queue handler for `calendar_event_not_removed`: asks the host to delete
 * a canceled event Rallly could not remove from their calendar. The subject
 * is the calendar entry.
 */
export const sendCalendarEventNotRemoved = Effect.fn(
  "calendars.entry.sendCalendarEventNotRemoved",
)(function* ({ subjectId }: { id: string; subjectId: string }) {
  const entry = yield* Effect.tryPromise({
    try: () => getCalendarEntryForEmail(subjectId),
    catch: failWith("Failed to load the calendar entry"),
  });
  if (!entry?.url || entry.status !== "remove_failed") {
    return yield* new QueuedEmailSkipped({
      reason: "Calendar entry no longer needs removing",
    });
  }
  const { url, user, scheduledEvent, notifyGuests } = entry;
  const branding = yield* Effect.tryPromise({
    try: () => getInstanceBranding(),
    catch: failWith("Failed to load branding"),
  });
  // The mailer logs and swallows transport failures, so its result is what
  // tells a sent email from a failed one.
  const sent = yield* Effect.tryPromise({
    try: () =>
      sendCalendarEventNotRemovedEmail({
        to: user.email,
        locale: user.locale ?? undefined,
        branding,
        props: { title: scheduledEvent.title, eventUrl: url, notifyGuests },
      }),
    catch: failWith("Email failed to render"),
  });
  if (!sent) {
    return yield* new QueuedEmailFailed({
      message: "Transport rejected the email",
    });
  }
});
