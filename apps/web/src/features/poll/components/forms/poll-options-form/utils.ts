import { addMinutesToWallTime, wallTimeExists } from "@/lib/datetime/wall-time";
import { dayjs } from "@/lib/dayjs";
import type { DateTimeOption } from "./types";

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
