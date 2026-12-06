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

const TIME_STEP_MINUTES = 15;
const DAY_MINUTES = 24 * 60;

/**
 * Wall-clock times a time picker offers, in 15 minute steps: the day of
 * `value`, or the 24 hours after `after`. Start times the poll's zone skips
 * when its clocks spring forward are left out; end times may fall in that
 * hour, and `value` itself always stays.
 */
export function getTimeOptions({
  value,
  after,
  timeZone,
}: {
  value: string;
  after?: string;
  timeZone?: string;
}) {
  const options: string[] = [];
  if (after) {
    for (let m = TIME_STEP_MINUTES; m <= DAY_MINUTES; m += TIME_STEP_MINUTES) {
      options.push(addMinutesToWallTime(after, m));
    }
  } else {
    const midnight = `${value.slice(0, 10)}T00:00:00`;
    for (let m = 0; m < DAY_MINUTES; m += TIME_STEP_MINUTES) {
      options.push(addMinutesToWallTime(midnight, m));
    }
  }
  if (after || !timeZone) {
    return options;
  }
  return options.filter(
    (option) => option === value || wallTimeExists(option, timeZone),
  );
}
