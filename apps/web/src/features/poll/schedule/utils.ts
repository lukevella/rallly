import type { ScheduleNotify } from "@/features/poll/schedule/types";
import {
  calendarDateToUTCMidnight,
  getCalendarDate,
  toISODate,
} from "@/lib/datetime/utils";
import { wallTimeToInstant } from "@/lib/datetime/wall-time";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// All-day events are floating: start/end sit at exactly UTC midnight with no
// time zone. The upcoming-events predicate, finalize emails, and ICS files all
// read all-day dates via UTC, so any other encoding renders off by one day.
export function getScheduledEventTimes({
  startTime,
  duration,
  timeZone,
}: {
  startTime: Date;
  duration: number;
  timeZone: string | null;
}) {
  if (duration > 0) {
    return {
      allDay: false as const,
      start: startTime,
      end: new Date(startTime.getTime() + duration * MINUTE_MS),
      timeZone,
    };
  }

  // Mixed polls used to encode date-only options at midnight in the poll's
  // zone; snap those to the zone's calendar date. Options already at UTC
  // midnight are correctly encoded and must not be shifted.
  const isUtcMidnight = startTime.getTime() % DAY_MS === 0;
  const start = calendarDateToUTCMidnight(
    timeZone && !isUtcMidnight
      ? getCalendarDate(startTime, timeZone)
      : toISODate(startTime),
  );

  return {
    allDay: true as const,
    start,
    end: new Date(start.getTime() + DAY_MS),
    timeZone: null,
  };
}

/**
 * The instants an option starts and ends at for someone in `viewerTimeZone`.
 * All-day dates and the times of a poll without a zone are floating, so they
 * fall where the viewer's own clock puts them.
 */
export function getOptionPeriod({
  viewerTimeZone,
  ...option
}: {
  startTime: Date;
  duration: number;
  timeZone: string | null;
  viewerTimeZone: string;
}) {
  const { allDay, start, end, timeZone } = getScheduledEventTimes(option);
  if (timeZone) {
    return { start, end };
  }
  const toInstant = (floating: Date) =>
    wallTimeToInstant(floating.toISOString().slice(0, 19), viewerTimeZone);
  const startInstant = toInstant(start);
  return {
    start: startInstant,
    // A day can last 23 or 25 hours. A timed option keeps its duration.
    end: allDay
      ? toInstant(end)
      : new Date(startInstant.getTime() + option.duration * MINUTE_MS),
  };
}

/**
 * The participants a schedule request notifies. Only a participant with an
 * email can be notified, so the others are left out of every mode. Returns
 * null when a selected id is not a participant of the poll.
 */
export function resolveNotifyParticipantIds({
  notify,
  participants,
}: {
  notify: ScheduleNotify;
  participants: { id: string; email: string | null }[];
}) {
  switch (notify.mode) {
    case "none":
      return [];
    case "all":
      return participants.filter((p) => p.email).map((p) => p.id);
    case "selected": {
      const selected = new Set(notify.participantIds);
      const known = new Set(participants.map((p) => p.id));
      if (notify.participantIds.some((id) => !known.has(id))) {
        return null;
      }
      return participants
        .filter((p) => p.email && selected.has(p.id))
        .map((p) => p.id);
    }
  }
}
