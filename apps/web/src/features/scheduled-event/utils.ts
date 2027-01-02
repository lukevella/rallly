import type { Prisma, ScheduledEventStatus } from "@rallly/database";
import { formatDateTime, formatDateTimeRange } from "@/lib/datetime/format";
import type { TimeFormat } from "@/lib/datetime/types";
import {
  calendarDateToUTCMidnight,
  getCalendarDate,
} from "@/lib/datetime/utils";
import {
  anchorFloatingTime,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import type { Status } from "./schema";
import type { EventRow, PollEvent } from "./types";

export interface FormattedEventDateTime {
  date: string;
  /** Undefined for all-day events; the email templates render a localized "All day" label. */
  time?: string;
}

interface FormatEventDateTimeOptions {
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone?: string | null;
  inviteeTimeZone?: string | null;
  /** Must match the locale the email template renders in. */
  locale?: string;
  /** The recipient's preferred hour cycle; the locale decides when unset. */
  timeFormat?: TimeFormat | null;
}

/**
 * Builds the date/time display strings for the finalized/canceled email
 * templates.
 *
 * Zone semantics:
 * - All-day events are stored as UTC midnight and format in UTC, so every
 *   recipient sees the same date.
 * - Fixed events (with a zone) render in the recipient's zone when known,
 *   falling back to the event's zone, with the zone name appended.
 * - Floating events (no zone) render their wall time, stored as UTC, with no
 *   zone name.
 */
export const formatEventDateTime = ({
  start,
  end,
  allDay,
  timeZone,
  inviteeTimeZone,
  locale = "en",
  timeFormat,
}: FormatEventDateTimeOptions): FormattedEventDateTime => {
  const displayTimeZone =
    allDay || !timeZone ? "UTC" : inviteeTimeZone || timeZone;
  return {
    date: formatDateTime(start, {
      preset: "dateLong",
      locale,
      timeZone: displayTimeZone,
    }),
    time: allDay
      ? undefined
      : formatDateTimeRange(start, end, {
          preset: "time",
          locale,
          timeFormat: timeFormat ?? undefined,
          timeZone: displayTimeZone,
          showTimeZone: Boolean(timeZone),
        }),
  };
};

// For allDay rows, `start`/`end` are calendar dates encoded as UTC midnight,
// not instants, so they must be compared against "today in the viewer's zone"
// encoded the same way. `end` is stored exclusive (start + 1 day), so
// `end > todayUtcMidnight` keeps an event through its final day and handles
// multi-day spans. The timed arm uses `end > now` so in-progress meetings
// still count as upcoming. A single core with the gt/lte complements side by
// side makes past the exact negation of upcoming structurally, so the two
// cannot drift apart.
function scheduledEventWhere({
  now,
  timeZone,
  past,
}: {
  now: Date;
  timeZone: string;
  past: boolean;
}) {
  const todayUtcMidnight = calendarDateToUTCMidnight(
    getCalendarDate(now, timeZone),
  );
  return {
    status: "confirmed",
    deletedAt: null,
    OR: [
      { allDay: false, end: past ? { lte: now } : { gt: now } },
      {
        allDay: true,
        end: past ? { lte: todayUtcMidnight } : { gt: todayUtcMidnight },
      },
    ],
  } satisfies Prisma.ScheduledEventWhereInput;
}

export function upcomingScheduledEventWhere(args: {
  now: Date;
  timeZone: string;
}) {
  return scheduledEventWhere({ ...args, past: false });
}

export function pastScheduledEventWhere(args: { now: Date; timeZone: string }) {
  return scheduledEventWhere({ ...args, past: true });
}

/**
 * Events with something still ahead, whatever their confirmation state: the
 * upcoming agenda plus unconfirmed bookings awaiting a decision.
 */
export function activeScheduledEventWhere(args: {
  now: Date;
  timeZone: string;
}) {
  return {
    ...scheduledEventWhere({ ...args, past: false }),
    status: { in: ["confirmed", "unconfirmed"] },
  } satisfies Prisma.ScheduledEventWhereInput;
}

/**
 * The one event a poll shows as its own: the latest that isn't canceled. A
 * poll keeps the events that were canceled when it was reopened.
 */
export const currentPollEvent = {
  where: { status: { not: "canceled" } },
  orderBy: { createdAt: "desc" },
  take: 1,
} satisfies Prisma.Poll$eventsArgs;

export type EventPhase = "canceled" | "ended" | "inProgress" | "upcoming";

/**
 * Resolves the registration-relevant phase of an event. Registration is only
 * open while the event is "upcoming"; every other phase blocks it.
 *
 * An all-day event is stored as UTC midnights that stand for calendar dates,
 * so its days begin and end at midnight in its own zone.
 */
export function getEventPhase({
  status,
  start,
  end,
  allDay,
  timeZone,
  now,
}: {
  status: ScheduledEventStatus;
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  now: Date;
}): EventPhase {
  const toInstant = (date: Date) =>
    allDay
      ? wallTimeToInstant(date.toISOString().slice(0, 10), timeZone ?? "UTC")
      : date;

  if (status === "canceled") {
    return "canceled";
  }
  if (now > toInstant(end)) {
    return "ended";
  }
  if (now >= toInstant(start)) {
    return "inProgress";
  }
  return "upcoming";
}

export function isEventFull({
  capacity,
  acceptedCount,
}: {
  capacity: number | null;
  acceptedCount: number;
}) {
  return capacity !== null && acceptedCount >= capacity;
}

export type RegistrationRefusal = "not_found" | "closed" | "full";

/** Why an event can't take another registration right now, or null if it can. */
export function getRegistrationRefusal({
  event,
  acceptedCount,
  now,
}: {
  event: {
    status: ScheduledEventStatus;
    start: Date;
    end: Date;
    allDay: boolean;
    timeZone: string | null;
    deletedAt: Date | null;
    capacity: number | null;
    registrationOpen: boolean;
  } | null;
  acceptedCount: number;
  now: Date;
}): RegistrationRefusal | null {
  if (!event || event.deletedAt) {
    return "not_found";
  }
  if (
    !event.registrationOpen ||
    getEventPhase({ ...event, now }) !== "upcoming"
  ) {
    return "closed";
  }
  if (isEventFull({ capacity: event.capacity, acceptedCount })) {
    return "full";
  }
  return null;
}

/**
 * The events list tab a single event appears under, for the viewer's
 * present. The per-row twin of scheduledEventWhere: allDay rows compare
 * their exclusive end date against today in the viewer's zone.
 */
export function getEventListStatus({
  status,
  allDay,
  end,
  now,
  timeZone,
}: {
  status: ScheduledEventStatus;
  allDay: boolean;
  end: Date;
  now: Date;
  timeZone: string;
}): Status {
  if (status === "canceled") {
    return "canceled";
  }
  if (status === "unconfirmed") {
    return "unconfirmed";
  }
  const boundary = allDay
    ? calendarDateToUTCMidnight(getCalendarDate(now, timeZone))
    : now;
  return end > boundary ? "upcoming" : "past";
}

function getPollEventPhase({
  event,
  now,
  timeZone,
}: {
  event: {
    status: ScheduledEventStatus;
    allDay: boolean;
    start: Date;
    end: Date;
    timeZone: string | null;
  };
  now: Date;
  timeZone: string;
}): PollEvent["phase"] {
  if (event.status === "canceled") {
    return "canceled";
  }
  // A timed event with no zone ends when the viewer's own clock says so.
  const floating =
    !event.allDay && event.timeZone === null
      ? anchorFloatingTime({ start: event.start, end: event.end, timeZone })
      : undefined;
  // By time alone, so an unconfirmed booking counts as ahead too.
  const status = getEventListStatus({
    status: "confirmed",
    allDay: event.allDay,
    end: floating?.end ?? event.end,
    now,
    timeZone,
  });
  return status === "past" ? "past" : "upcoming";
}

/**
 * A poll's events in the order its page lists them: what is still ahead,
 * soonest first, then what ended or was canceled, latest first.
 */
export function toPollEvents({
  events,
  now,
  timeZone,
}: {
  events: (Omit<PollEvent, "phase" | "isThisYear"> & {
    status: ScheduledEventStatus;
  })[];
  now: Date;
  /** The viewer's zone. */
  timeZone: string;
}): PollEvent[] {
  const thisYear = getCalendarDate(now, timeZone).slice(0, 4);
  const listed = events.map((event) => {
    const zone = event.allDay || event.timeZone === null ? "UTC" : timeZone;
    return {
      id: event.id,
      title: event.title,
      start: event.start,
      end: event.end,
      allDay: event.allDay,
      timeZone: event.timeZone,
      userId: event.userId,
      phase: getPollEventPhase({ event, now, timeZone }),
      isThisYear: getCalendarDate(event.start, zone).startsWith(thisYear),
    };
  });
  return [
    ...listed
      .filter((event) => event.phase === "upcoming")
      .sort((a, b) => a.start.getTime() - b.start.getTime()),
    ...listed
      .filter((event) => event.phase !== "upcoming")
      .sort((a, b) => b.start.getTime() - a.start.getTime()),
  ];
}

export function toEventRow(
  event: Omit<EventRow, "attendeeCount"> & { invites: unknown[] },
): EventRow {
  return {
    id: event.id,
    title: event.title,
    status: event.status,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone,
    conferencing: event.conferencing,
    createdBy: event.createdBy,
    attendeeCount: event.invites.length,
  };
}
