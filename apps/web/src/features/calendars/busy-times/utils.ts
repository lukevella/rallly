import type { BusyTime } from "@/features/calendars/types";

/** Whether any of the times overlaps the period. Touching it is not enough. */
export function isBusyDuring(
  busyTimes: BusyTime[],
  period: { start: Date; end: Date },
) {
  return busyTimes.some(
    ({ start, end }) => start < period.end && end > period.start,
  );
}

/**
 * Joins times that overlap or touch, so each busy period is listed once. A time
 * that says what the user is busy with stays as it is.
 */
export function mergeBusyTimes(busyTimes: BusyTime[]): BusyTime[] {
  const merged: BusyTime[] = [];
  const sorted = busyTimes
    .filter(({ event }) => !event)
    .toSorted((a, b) => a.start.getTime() - b.start.getTime());
  for (const { start, end } of sorted) {
    const last = merged.at(-1);
    if (last && start <= last.end) {
      if (end > last.end) {
        last.end = end;
      }
    } else {
      merged.push({ start, end });
    }
  }
  return [...merged, ...busyTimes.filter(({ event }) => event)];
}
