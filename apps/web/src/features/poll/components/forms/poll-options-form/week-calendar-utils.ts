import type { CalendarEvent } from "@rallly/ui/event-calendar";
import type { BusyEvent, BusyTime } from "@/features/calendars/types";
import {
  addMinutesToWallTime,
  instantToWallTime,
  wallTimeExists,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import type { DateTimeOption, TimeOption } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export const DURATION_CAP_MINUTES = 60 * 24;

/**
 * Option strings are floating wall-clock times with no zone of their own; the
 * poll's zone is applied once, on save. The picker lays them out in UTC, which
 * has no DST, and reads and writes every string as if it were UTC, so the row
 * that says 10:00 is always the string 10:00 whatever the browser's zone.
 */
export const FLOATING_TIME_ZONE = "UTC";

export const floatingToDate = (wallTime: string) => new Date(`${wallTime}Z`);

export const dateToFloating = (date: Date) => date.toISOString().slice(0, 19);

/** The instant `date` expressed on the floating grid as clocks read it in `timeZone`. */
export const instantToFloating = (date: Date, timeZone: string) =>
  floatingToDate(instantToWallTime(date, timeZone));

/** The instant clocks in `timeZone` read the floating `date`. */
export const floatingToInstant = (date: Date, timeZone: string) =>
  wallTimeToInstant(dateToFloating(date), timeZone);

/**
 * The floating time where the past ends on a clock in `timeZone`. This is the
 * current time, except when an hour repeats: its times save as their first
 * occurrence, so the second time round the whole hour has passed.
 */
export function pastEndIn(now: Date, timeZone: string) {
  const current = instantToFloating(now, timeZone);
  // Floating times have no milliseconds.
  const nowSeconds = Math.floor(now.getTime() / 1000) * 1000;
  const hasPassed = (date: Date) =>
    floatingToInstant(date, timeZone).getTime() < nowSeconds;
  if (!hasPassed(current)) {
    return current;
  }
  const end = new Date(current);
  end.setUTCSeconds(0);
  while (hasPassed(end)) {
    end.setUTCMinutes(end.getUTCMinutes() + 1);
  }
  return end;
}

/**
 * The instants the week holding `date` starts and ends at on a grid that runs
 * on `gridTimeZone`. Which day `date` falls on is read in the viewer's zone, as
 * the grid does.
 */
export function weekPeriod(
  date: Date,
  {
    weekStart,
    viewerTimeZone,
    gridTimeZone,
  }: { weekStart: number; viewerTimeZone: string; gridTimeZone: string },
) {
  const day = instantToFloating(date, viewerTimeZone);
  day.setUTCHours(0, 0, 0, 0);
  const daysIntoWeek = (day.getUTCDay() - weekStart + 7) % 7;
  const start = new Date(day.getTime() - daysIntoWeek * DAY_MS);
  return {
    start: floatingToInstant(start, gridTimeZone),
    end: floatingToInstant(
      new Date(start.getTime() + 7 * DAY_MS),
      gridTimeZone,
    ),
  };
}

/**
 * Where busy times lie on a grid that runs on `timeZone`. In an hour that
 * repeats, a grid time is its first occurrence, so both ends resolve the way
 * the end of the past does. All-day events keep their dates in every zone.
 */
export function busyTimesToFloating(
  busyTimes: BusyTime[],
  timeZone: string,
): BusyTime[] {
  return busyTimes
    .map(({ start, end, event }) => ({
      ...(event?.dates
        ? {
            start: floatingToDate(`${event.dates.start}T00:00:00`),
            end: floatingToDate(`${event.dates.end}T00:00:00`),
          }
        : {
            start: pastEndIn(start, timeZone),
            end: pastEndIn(end, timeZone),
          }),
      event,
    }))
    .filter(({ start, end }) => start < end);
}

/** The organizer's own events, for reference next to the poll's options. */
export function busyEventsToEvents(
  floatingBusyTimes: BusyTime[],
): CalendarEvent<BusyEvent>[] {
  return floatingBusyTimes.flatMap(({ start, end, event }, index) =>
    event
      ? [
          {
            id: `busy:${index}`,
            title: event.title ?? "",
            start,
            end,
            allDay: event.dates !== null,
            color: event.color ?? "var(--color-gray-400)",
            static: true,
            readOnly: true,
            data: event,
          },
        ]
      : [],
  );
}

/** The part of each time that falls on `day`, in minutes from its midnight. */
export function minuteRangesOn(
  day: Date,
  times: { start: Date; end: Date }[],
): Array<[number, number]> {
  const toMinutes = (time: Date) =>
    Math.min(
      Math.max((time.getTime() - day.getTime()) / 60_000, 0),
      DURATION_CAP_MINUTES,
    );
  return times
    .map(({ start, end }): [number, number] => [
      toMinutes(start),
      toMinutes(end),
    ])
    .filter(([start, end]) => start < end);
}

/**
 * Whether the slot starts at a time clocks in `timeZone` actually read. Only
 * the start matters: a slot may run across the hour the clocks skip.
 */
export const startExistsIn = (option: TimeOption, timeZone: string) =>
  wallTimeExists(option.start, timeZone);

export function eventId(option: DateTimeOption): string {
  return option.type === "date"
    ? `date:${option.date}`
    : `slot:${option.start}_${option.end}`;
}

export function optionsToEvents(options: DateTimeOption[]): CalendarEvent[] {
  // Month view can hold identical options, and events need unique ids.
  const seen = new Map<string, number>();
  const uniqueId = (option: DateTimeOption) => {
    const id = eventId(option);
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return count === 0 ? id : `${id}#${count}`;
  };
  return options.map((option) => {
    if (option.type === "date") {
      // An exclusive end at the next floating midnight, never zero-length.
      const start = floatingToDate(`${option.date}T00:00:00`);
      return {
        id: uniqueId(option),
        title: "",
        start,
        end: new Date(start.getTime() + DURATION_CAP_MINUTES * 60_000),
        allDay: true,
      };
    }
    return {
      id: uniqueId(option),
      title: "",
      start: floatingToDate(option.start),
      end: floatingToDate(option.end),
    };
  });
}

export function slotToTimeOption(start: Date, end: Date): TimeOption {
  return {
    type: "timeSlot",
    start: dateToFloating(start),
    end: dateToFloating(end),
  };
}

/** The first option with the slot's times, or -1. */
export function indexOfSlot(options: DateTimeOption[], slot: TimeOption) {
  return options.findIndex(
    (option) =>
      option.type === "timeSlot" &&
      option.start === slot.start &&
      option.end === slot.end,
  );
}

export function isDuplicate(
  options: DateTimeOption[],
  candidate: TimeOption,
): boolean {
  return indexOfSlot(options, candidate) !== -1;
}

export function durationMinutes(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60_000);
}

const SKIP_STEP_MINUTES = 15;

/**
 * Minute ranges [start, end) of `date` (YYYY-MM-DD) that clocks in `timeZone`
 * skip when they spring forward. Empty on every other day.
 */
export function skippedMinuteRanges(date: string, timeZone: string) {
  const midnight = `${date}T00:00:00`;
  const nextMidnight = addMinutesToWallTime(midnight, DURATION_CAP_MINUTES);
  const dayLength =
    wallTimeToInstant(nextMidnight, timeZone).getTime() -
    wallTimeToInstant(midnight, timeZone).getTime();
  if (dayLength >= DURATION_CAP_MINUTES * 60_000) {
    return [];
  }
  const ranges: Array<[number, number]> = [];
  for (let m = 0; m < DURATION_CAP_MINUTES; m += SKIP_STEP_MINUTES) {
    if (wallTimeExists(addMinutesToWallTime(midnight, m), timeZone)) {
      continue;
    }
    const last = ranges.at(-1);
    if (last && last[1] === m) {
      last[1] = m + SKIP_STEP_MINUTES;
    } else {
      ranges.push([m, m + SKIP_STEP_MINUTES]);
    }
  }
  return ranges;
}
