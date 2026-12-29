import type { BusyTime } from "@/features/calendars/types";

/** Joins times that overlap or touch, so each busy period is listed once. */
export function mergeBusyTimes(busyTimes: BusyTime[]): BusyTime[] {
  const merged: BusyTime[] = [];
  const sorted = busyTimes.toSorted(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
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
  return merged;
}
