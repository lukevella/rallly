import {
  resolveTimeZone,
  resolveTimeZoneAtWallTime,
} from "@/lib/datetime/time-zone-overrides";

const wallTimePattern =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?$/;

/** Wall-clock fields encoded as if they were UTC, or NaN when unparseable. */
const parseWallTime = (wallTime: string) => {
  const match = wallTimePattern.exec(wallTime);
  if (!match) {
    return Number.NaN;
  }
  const [, year, month, day, hour = "0", minute = "0", second = "0", ms = "0"] =
    match;
  return Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(ms.padEnd(3, "0")),
  );
};

/** Whether `value` is a wall time the helpers here can read. */
export function isWallTime(value: string) {
  return !Number.isNaN(parseWallTime(value));
}

const formatters = new Map<string, Intl.DateTimeFormat>();

const getFormatter = (timeZone: string) => {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
};

/** Wall-clock fields of `instant` in `timeZone`, encoded as if they were UTC. */
const wallTimeAt = (instant: number, timeZone: string) => {
  const parts = getFormatter(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return (
    Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    ) +
    (((instant % 1000) + 1000) % 1000)
  );
};

const offsetAt = (instant: number, timeZone: string) =>
  wallTimeAt(instant, timeZone) - instant;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The instant at which clocks in `timeZone` read `wallTime`
 * (YYYY-MM-DD, optionally followed by THH:mm[:ss], with no offset).
 *
 * A time skipped by a forward transition resolves as if the clocks had not
 * yet moved (02:30 on a spring-forward day becomes 03:30); a time repeated by
 * a backward transition resolves to its first occurrence.
 */
export function wallTimeToInstant(wallTime: string, timeZone: string) {
  const wall = parseWallTime(wallTime);
  if (Number.isNaN(wall)) {
    return new Date(Number.NaN);
  }
  const zone = resolveTimeZoneAtWallTime(timeZone, wallTime);
  const offsetBefore = offsetAt(wall - DAY_MS, zone);
  const offsetAfter = offsetAt(wall + DAY_MS, zone);
  const candidates = [wall - offsetBefore, wall - offsetAfter].filter(
    (instant) => wallTimeAt(instant, zone) === wall,
  );
  return new Date(
    candidates.length > 0 ? Math.min(...candidates) : wall - offsetBefore,
  );
}

/**
 * What clocks in `timeZone` read at `instant`, as YYYY-MM-DDTHH:mm:ss with no
 * offset.
 */
export function instantToWallTime(instant: Date, timeZone: string) {
  const wall = wallTimeAt(
    instant.getTime(),
    resolveTimeZone(timeZone, instant),
  );
  return new Date(wall).toISOString().slice(0, 19);
}

/** Minutes from one wall-clock time to another, ignoring any zone. */
export function wallTimeDiffInMinutes(from: string, to: string) {
  return (parseWallTime(to) - parseWallTime(from)) / 60_000;
}

/** `wallTime` moved by `minutes` on the clock face, ignoring any zone. */
export function addMinutesToWallTime(wallTime: string, minutes: number) {
  return new Date(parseWallTime(wallTime) + minutes * 60_000)
    .toISOString()
    .slice(0, 19);
}

/**
 * Whether clocks in `timeZone` ever read `wallTime`. False for a time skipped
 * by a forward transition (02:30 on a spring-forward day).
 */
export function wallTimeExists(wallTime: string, timeZone: string) {
  const instant = wallTimeToInstant(wallTime, timeZone);
  return (
    !Number.isNaN(instant.getTime()) &&
    wallTimeDiffInMinutes(wallTime, instantToWallTime(instant, timeZone)) === 0
  );
}

const toWallTime = (date: Date) => date.toISOString().slice(0, 19);

// Calendar files carry minutes, so ordering is decided at that precision.
const toMinute = (date: Date) => Math.floor(date.getTime() / 60_000);

/**
 * The instants a floating period, encoded as if it were UTC, falls on in
 * `timeZone`. Undefined when the zone is unknown.
 */
export function anchorFloatingTime({
  start,
  end,
  timeZone,
}: {
  start: Date;
  end: Date;
  timeZone: string;
}) {
  try {
    const anchoredStart = wallTimeToInstant(toWallTime(start), timeZone);
    const anchoredEnd = wallTimeToInstant(toWallTime(end), timeZone);
    // A start in a skipped hour moves forward and can overtake the end;
    // DTEND must stay after DTSTART, so keep the wall clock duration.
    return {
      start: anchoredStart,
      end:
        toMinute(anchoredEnd) > toMinute(anchoredStart)
          ? anchoredEnd
          : new Date(
              anchoredStart.getTime() + (end.getTime() - start.getTime()),
            ),
    };
  } catch {
    // An unknown zone makes Intl throw; floating is the honest fallback.
    return undefined;
  }
}
