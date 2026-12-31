import { busyTimesDuring } from "@/features/calendars/busy-times/utils";
import type { BusyCalendar, BusyTime } from "@/features/calendars/types";
import { getOptionPeriod } from "@/features/poll/schedule/utils";
import {
  addMinutesToWallTime,
  wallTimeDiffInMinutes,
  wallTimeExists,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import { dayjs } from "@/lib/dayjs";
import type { DateTimeOption, TimeOption } from "./types";

// Options are floating wall-clock strings, so times are computed on the
// strings themselves and never pass through the browser's zone.
export const middayOf = (date: string) => `${date}T12:00:00`;

/** Local noon of the option's calendar date, for navigating the date picker. */
export const navigationDateOf = (wallTime: string) =>
  new Date(middayOf(wallTime.slice(0, 10)));

/** A poll is all-day when every option is a whole-day date. */
export const isAllDay = (options: DateTimeOption[]) =>
  options.length > 0 && options.every((option) => option.type === "date");

/**
 * Whether the form is picking whole days. Before anything is picked, the
 * duration decides: 0 is "All day".
 */
export const isPickingAllDay = ({
  options,
  duration,
}: {
  options: DateTimeOption[];
  duration: number;
}) => (options.length > 0 ? isAllDay(options) : duration === 0);

/**
 * The zones a poll is saved with: the entry zone its times were picked in,
 * and the zone every viewer sees, if any. An all-day poll has neither.
 */
export const toPollTimeZones = ({
  options,
  timeZone,
  displayTimeZone,
}: {
  options: DateTimeOption[];
  timeZone: string;
  displayTimeZone: string | null;
}) =>
  isAllDay(options)
    ? { timeZone: null, displayTimeZone: null }
    : { timeZone, displayTimeZone };

/** All options in a poll need to be the same type. */
export const hasMixedOptionTypes = (options: DateTimeOption[]) =>
  options.some((option) => option.type !== options[0]?.type);

export const formatDateWithoutTime = (date: Date): string => {
  return dayjs(date).format("YYYY-MM-DD");
};

export const removeAllOptionsForDay = (
  options: DateTimeOption[],
  date: Date,
) => {
  return options.filter((option) => {
    return !dayjs(date).isSame(
      option.type === "date" ? option.date : option.start,
      "day",
    );
  });
};

/** The zones that place an option in time. */
type OptionZones = {
  /** The poll's zone. A floating poll has none. */
  timeZone: string | undefined;
  viewerTimeZone: string;
};

/**
 * The instants a time option starts and ends at once the poll is saved and
 * finalized. A poll with a zone stores a duration, so its end can differ from
 * the wall time picked here when the clocks change during the option.
 */
const optionPeriod = (
  option: TimeOption,
  { timeZone, viewerTimeZone }: OptionZones,
) =>
  getOptionPeriod({
    startTime: wallTimeToInstant(option.start, timeZone ?? "UTC"),
    duration: wallTimeDiffInMinutes(option.start, option.end),
    timeZone: timeZone ?? null,
    viewerTimeZone,
  });

/** Whether an option hasn't ended. Once it has, a conflict no longer matters. */
export const isUpcoming = (
  option: TimeOption,
  { now, ...zones }: OptionZones & { now: Date },
) => optionPeriod(option, zones).end > now;

/**
 * The calendars, each once, that show the organizer as busy during an option
 * that is still to come. This compares instants, as wall times are ambiguous
 * when clocks go back.
 */
export function conflictingCalendars(
  option: TimeOption,
  {
    busyTimes,
    now,
    ...zones
  }: OptionZones & { busyTimes: BusyTime[]; now: Date },
): BusyCalendar[] {
  if (!isUpcoming(option, { now, ...zones })) {
    return [];
  }
  const conflicts = busyTimesDuring(busyTimes, optionPeriod(option, zones));
  return [
    ...new Map(
      conflicts.map(({ calendar }) => [calendar.id, calendar]),
    ).values(),
  ];
}

export const hasConflict = (
  ...params: Parameters<typeof conflictingCalendars>
) => conflictingCalendars(...params).length > 0;

const HOUR_MS = 60 * 60 * 1000;

/**
 * The calendar months in `timeZone` that hold the time options, each once.
 * Whole months, so changing an option's time asks for nothing new. Each has an
 * hour more, as an option ends that much later than its wall time when clocks
 * go forward during it.
 */
export function optionMonthPeriods(options: TimeOption[], timeZone: string) {
  const months = new Set(
    options.flatMap(({ start, end }) => [start.slice(0, 7), end.slice(0, 7)]),
  );
  return [...months].sort().map((month) => {
    const next = new Date(`${month}-01T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    return {
      start: wallTimeToInstant(`${month}-01T00:00:00`, timeZone),
      end: new Date(
        wallTimeToInstant(next.toISOString().slice(0, 19), timeZone).getTime() +
          HOUR_MS,
      ),
    };
  });
}

const DAY_MINUTES = 24 * 60;

/** Wall times may be saved without seconds; compare them in one shape. */
const withSeconds = (wallTime: string) =>
  wallTime.length === 16 ? `${wallTime}:00` : wallTime;

/**
 * The wall-clock time a time input's `HH:mm` lands on. Seconds the time
 * already had are kept: they aren't editable, and dropping them would change
 * the saved timestamp the option is identified by. A start time stays on
 * `value`'s day, and is `null` when the poll's zone skips it as its clocks
 * spring forward. An end time is the first such time after `after`, so an end
 * at or before the start rolls over to the next day; it takes the start's
 * seconds so the slot stays a whole number of minutes, which is how its
 * duration is stored.
 */
export function resolvePickedTime({
  value,
  time,
  after,
  timeZone,
}: {
  value: string;
  time: string;
  after?: string;
  timeZone?: string;
}) {
  if (after) {
    const start = withSeconds(after);
    const sameDay = `${start.slice(0, 10)}T${time}${start.slice(16)}`;
    return sameDay > start
      ? sameDay
      : addMinutesToWallTime(sameDay, DAY_MINUTES);
  }
  const current = withSeconds(value);
  const picked = `${current.slice(0, 10)}T${time}${current.slice(16)}`;
  if (timeZone && picked !== current && !wallTimeExists(picked, timeZone)) {
    return null;
  }
  return picked;
}
