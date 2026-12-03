const MINUTE = 60_000;
const DAY = 86_400_000;

export const WORK_START_MINUTES = 9 * 60;
export const WORK_END_MINUTES = 17 * 60;

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string) {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function getWallClock(timeZone: string, instant: Date) {
  const values: Record<string, number> = {};
  for (const part of getPartsFormatter(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") {
      values[part.type] = Number(part.value);
    }
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 1,
    day: values.day ?? 1,
    hour: (values.hour ?? 0) % 24,
    minute: values.minute ?? 0,
  };
}

function parseDate(date: string) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return { year, month, day };
}

export function getOffsetMinutes(timeZone: string, instant: Date) {
  let formatter = offsetFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset",
    });
    offsetFormatters.set(timeZone, formatter);
  }
  const name =
    formatter.formatToParts(instant).find((p) => p.type === "timeZoneName")
      ?.value ?? "GMT";
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!match) {
    return 0;
  }
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
}

export function formatUtcOffset(minutes: number) {
  const sign = minutes < 0 ? "−" : "+";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return rest
    ? `UTC${sign}${hours}:${String(rest).padStart(2, "0")}`
    : `UTC${sign}${hours}`;
}

/** Instant of a wall clock time (minutes after local midnight) on a date */
export function zonedWallTime(date: string, minutes: number, timeZone: string) {
  const { year, month, day } = parseDate(date);
  const utcWall = Date.UTC(year, month - 1, day, 0, minutes);
  // A transition near this wall time sits between the offsets a day either
  // side of it, so the instant uses one of those two
  const before = getOffsetMinutes(timeZone, new Date(utcWall - DAY));
  const after = getOffsetMinutes(timeZone, new Date(utcWall + DAY));
  const matches = [before, after]
    .map((offset) => utcWall - offset * MINUTE)
    .filter(
      (instant) =>
        getOffsetMinutes(timeZone, new Date(instant)) ===
        (utcWall - instant) / MINUTE,
    );
  // A repeated time takes its first occurrence; a time in a gap matches
  // neither and is read with the offset before the gap (RFC 5545)
  return new Date(
    matches.length ? Math.min(...matches) : utcWall - before * MINUTE,
  );
}

export function zonedMidnight(date: string, timeZone: string) {
  return zonedWallTime(date, 0, timeZone);
}

export function getLocalParts(
  timeZone: string,
  instant: Date,
  anchorDate: string,
) {
  const wall = getWallClock(timeZone, instant);
  const anchor = parseDate(anchorDate);
  const dayDelta = Math.round(
    (Date.UTC(wall.year, wall.month - 1, wall.day) -
      Date.UTC(anchor.year, anchor.month - 1, anchor.day)) /
      DAY,
  );
  return { minutes: wall.hour * 60 + wall.minute, dayDelta };
}

export function getRowCells(timeZone: string, dayStart: Date, dayEnd: Date) {
  const wall = getWallClock(timeZone, dayStart);
  let cellStart = dayStart.getTime() - wall.minute * MINUTE;
  const cells: { offsetMinutes: number; hour: number }[] = [];
  while (cellStart < dayEnd.getTime()) {
    cells.push({
      offsetMinutes: Math.round((cellStart - dayStart.getTime()) / MINUTE),
      hour: getWallClock(timeZone, new Date(cellStart)).hour,
    });
    cellStart += 60 * MINUTE;
  }
  return cells;
}

export function isWithinWorkingHours(
  timeZone: string,
  start: Date,
  durationMinutes: number,
) {
  const startWall = getWallClock(timeZone, start);
  const endWall = getWallClock(
    timeZone,
    new Date(start.getTime() + durationMinutes * MINUTE),
  );
  const sameDay =
    startWall.year === endWall.year &&
    startWall.month === endWall.month &&
    startWall.day === endWall.day;
  return (
    sameDay &&
    startWall.hour * 60 + startWall.minute >= WORK_START_MINUTES &&
    endWall.hour * 60 + endWall.minute <= WORK_END_MINUTES
  );
}

/** Whether the locale writes times on a 12 hour clock */
export function prefers12Hour(locale: string) {
  const { hourCycle } = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
  }).resolvedOptions();
  return hourCycle === "h11" || hourCycle === "h12";
}
