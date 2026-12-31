import type { BusyTime } from "@/features/calendars/types";

/** The times that overlap the period. Touching it is not enough. */
export const busyTimesDuring = (
  busyTimes: BusyTime[],
  period: { start: Date; end: Date },
) =>
  busyTimes.filter(
    ({ start, end }) => start < period.end && end > period.start,
  );

export const isBusyDuring = (
  busyTimes: BusyTime[],
  period: { start: Date; end: Date },
) => busyTimesDuring(busyTimes, period).length > 0;

/**
 * Joins times in the same calendar that overlap or touch, so each of its busy
 * periods is listed once. A time that says what the user is busy with stays as
 * it is.
 */
export function mergeBusyTimes(busyTimes: BusyTime[]): BusyTime[] {
  const merged: BusyTime[] = [];
  const lastInCalendar = new Map<string, BusyTime>();
  const sorted = busyTimes
    .filter(({ event }) => !event)
    .toSorted((a, b) => a.start.getTime() - b.start.getTime());
  for (const time of sorted) {
    const last = lastInCalendar.get(time.calendar.id);
    if (last && time.start <= last.end) {
      if (time.end > last.end) {
        last.end = time.end;
      }
    } else {
      const next = { ...time };
      lastInCalendar.set(time.calendar.id, next);
      merged.push(next);
    }
  }
  return [...merged, ...busyTimes.filter(({ event }) => event)];
}
