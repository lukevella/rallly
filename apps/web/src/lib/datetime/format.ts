import {
  resolveTimeZone,
  toEngineTimeZone,
} from "@/lib/datetime/time-zone-overrides";
import type { DateInput, TimeFormat } from "@/lib/datetime/types";

export type DatePreset =
  | "date"
  | "dateLong"
  | "dateFull"
  | "weekday"
  | "weekdayShort"
  | "weekdayMonthDay"
  | "monthYear"
  | "monthYearShort"
  | "monthShort"
  | "monthDay"
  | "monthDayShort"
  | "weekdayDay"
  | "weekdayMonthDayShort"
  | "year"
  | "day";

export type DateTimePreset = DatePreset | "time" | "datetime";

export type FormatDateTimeOptions = {
  preset?: DateTimePreset;
  locale: string;
  timeFormat?: TimeFormat;
  timeZone?: string;
  showTimeZone?: boolean;
};

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

function resolveOptionalTimeZone(timeZone: string | undefined, date: Date) {
  return timeZone ? resolveTimeZone(timeZone, date) : timeZone;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function getCachedIntlDateFormatter({
  preset = "datetime",
  locale,
  timeFormat,
  timeZone,
  showTimeZone,
}: FormatDateTimeOptions) {
  const options = {
    ...presetOptions(preset, timeFormat),
    // An empty string is an invalid IANA zone and throws; treat it as "unset".
    timeZone: timeZone || undefined,
    timeZoneName: showTimeZone ? ("short" as const) : undefined,
  };
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, f);
  }
  return f;
}

const zoneLabelFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * A substitute zone keeps the right clock but carries its own name ("EST"
 * for Winnipeg), so the name comes from the zone that was asked for. Generic
 * names ("CT") are read in a year every engine agrees on: engines name a zone
 * by its standard time ("MST") when they see no clock changes around the date.
 */
const zoneLabelInstant = Date.UTC(2025, 6, 1);

function getZoneLabel(locale: string, timeZone: string) {
  const key = `${locale}|${timeZone}`;
  let f = zoneLabelFormatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(locale, {
        timeZone,
        timeZoneName: "shortGeneric",
      });
    } catch {
      // Engines without generic names (Chrome < 95, Safari < 15.4).
      f = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" });
    }
    zoneLabelFormatters.set(key, f);
  }
  return f
    .formatToParts(zoneLabelInstant)
    .find((part) => part.type === "timeZoneName")?.value;
}

function joinWithZoneLabel(
  parts: Intl.DateTimeFormatPart[],
  label: string | undefined,
) {
  return parts
    .map((part) => (part.type === "timeZoneName" && label ? label : part.value))
    .join("");
}

function presetOptions(
  preset: DateTimePreset,
  timeFormat?: TimeFormat,
): Intl.DateTimeFormatOptions {
  // Leave hourCycle undefined when there's no preference so the locale
  // decides. h23/h12 rather than hour12: false, which legacy engines can
  // resolve to h24 ("24:00" instead of "00:00").
  const hourCycle = timeFormat
    ? timeFormat === "hours12"
      ? ("h12" as const)
      : ("h23" as const)
    : undefined;
  switch (preset) {
    case "time":
      return {
        hour: hourCycle === "h23" ? "2-digit" : "numeric",
        minute: "2-digit",
        hourCycle,
      };
    case "date":
      return {
        year: "numeric",
        month: "short",
        day: "numeric",
      };
    case "dateLong":
      return {
        year: "numeric",
        month: "long",
        day: "numeric",
      };
    case "dateFull":
      return {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      };
    case "weekday":
      return { weekday: "long" };
    case "weekdayShort":
      return { weekday: "short" };
    case "weekdayMonthDay":
      return { weekday: "long", month: "long", day: "numeric" };
    case "monthYear":
      return { month: "long", year: "numeric" };
    case "monthYearShort":
      return { month: "short", year: "numeric" };
    case "monthShort":
      return { month: "short" };
    case "weekdayMonthDayShort":
      return { weekday: "short", month: "short", day: "numeric" };
    case "year":
      return { year: "numeric" };
    case "day":
      return { day: "numeric" };
    case "monthDay":
      return { month: "long", day: "numeric" };
    case "monthDayShort":
      return { month: "short", day: "numeric" };
    case "weekdayDay":
      return { weekday: "short", day: "numeric" };
    case "datetime":
      return {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: hourCycle === "h23" ? "2-digit" : "numeric",
        minute: "2-digit",
        hourCycle,
      };
  }
}

export function formatDateTime(
  value: DateInput,
  options: FormatDateTimeOptions,
): string {
  const date = toDate(value);
  const timeZone = resolveOptionalTimeZone(options.timeZone, date);
  const formatter = getCachedIntlDateFormatter({ ...options, timeZone });
  if (
    options.showTimeZone &&
    options.timeZone &&
    timeZone !== options.timeZone
  ) {
    return joinWithZoneLabel(
      formatter.formatToParts(date),
      getZoneLabel(options.locale, toEngineTimeZone(options.timeZone)),
    );
  }
  return formatter.format(date);
}

/** Days since the epoch of the calendar date `date` falls on in `timeZone`. */
function calendarDayNumber(date: Date, timeZone: string | undefined) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || undefined,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day")) / 86_400_000;
}

export function formatDateTimeRange(
  start: DateInput,
  end: DateInput,
  options: FormatDateTimeOptions,
): string {
  const startDate = toDate(start);
  const endDate = toDate(end);
  const startTimeZone = resolveOptionalTimeZone(options.timeZone, startDate);
  const endTimeZone = resolveOptionalTimeZone(options.timeZone, endDate);
  if (options.preset === "time") {
    // Intl widens a time range that crosses midnight to both full dates; a
    // time-only range marks the end's day offset instead ("11 PM – 3 AM +1").
    const daysLater =
      calendarDayNumber(endDate, endTimeZone) -
      calendarDayNumber(startDate, startTimeZone);
    if (daysLater > 0) {
      const endParts = getCachedIntlDateFormatter({
        ...options,
        timeZone: endTimeZone,
      }).formatToParts(endDate);
      // Keep the offset on the time, ahead of any zone label that follows it.
      const lastTimePart = endParts.findLastIndex(
        (part) => part.type !== "literal" && part.type !== "timeZoneName",
      );
      endParts.splice(lastTimePart + 1, 0, {
        type: "literal",
        value: ` +${daysLater}`,
      });
      const zoneLabel =
        options.showTimeZone &&
        options.timeZone &&
        endTimeZone !== options.timeZone
          ? getZoneLabel(options.locale, options.timeZone)
          : undefined;
      // Both ends go through formatToParts: format() can space a day period
      // differently (U+0020 vs U+202F), which would mismatch the two ends.
      const startParts = getCachedIntlDateFormatter({
        ...options,
        timeZone: startTimeZone,
        showTimeZone: false,
      }).formatToParts(startDate);
      return `${joinWithZoneLabel(startParts, undefined)} – ${joinWithZoneLabel(endParts, zoneLabel)}`;
    }
  }
  const formatter = getCachedIntlDateFormatter({
    ...options,
    timeZone: startTimeZone,
  });
  if (startTimeZone === endTimeZone) {
    if (
      options.showTimeZone &&
      options.timeZone &&
      startTimeZone !== options.timeZone
    ) {
      return joinWithZoneLabel(
        formatter.formatRangeToParts(startDate, endDate),
        getZoneLabel(options.locale, toEngineTimeZone(options.timeZone)),
      );
    }
    return formatter.formatRange(startDate, endDate);
  }
  // Only a range crossing an override cutoff lands here; no single zone
  // formats both ends correctly, so each end gets its own.
  return `${formatDateTime(startDate, options)} – ${formatDateTime(endDate, options)}`;
}

/**
 * Start and end times formatted apart, for a range whose ends are styled
 * differently: each keeps its own day period, and an end on a later day in
 * the display zone carries its offset ("00:00 +1"), as `formatDateTimeRange`
 * marks it.
 */
export function formatTimeRangeEnds(
  start: DateInput,
  end: DateInput,
  options: Omit<FormatDateTimeOptions, "preset" | "showTimeZone">,
) {
  const startDate = toDate(start);
  const endDate = toDate(end);
  const daysLater =
    calendarDayNumber(
      endDate,
      resolveOptionalTimeZone(options.timeZone, endDate),
    ) -
    calendarDayNumber(
      startDate,
      resolveOptionalTimeZone(options.timeZone, startDate),
    );
  const endTime = formatDateTime(endDate, { ...options, preset: "time" });
  return {
    start: formatDateTime(startDate, { ...options, preset: "time" }),
    end: daysLater > 0 ? `${endTime} +${daysLater}` : endTime,
  };
}

// All-day values are stored as UTC midnight, so they always format in UTC.
export function formatDate(
  value: DateInput,
  options: { preset?: DatePreset; locale: string },
): string {
  return formatDateTime(value, {
    preset: options.preset ?? "dateLong",
    locale: options.locale,
    timeZone: "UTC",
  });
}

export type DateParts = {
  weekday: string;
  day: string;
  month: string;
  year: string;
};

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Decomposed short parts for chip-style UI (dow/day/month/year columns).
 * One formatToParts call keeps the parts consistent with each other instead
 * of running parallel formatters.
 */
export function formatDateParts(
  value: DateInput,
  options: { locale: string; timeZone?: string },
): DateParts {
  const date = toDate(value);
  const timeZone = resolveOptionalTimeZone(options.timeZone, date);
  const key = `${options.locale}|${timeZone ?? ""}`;
  let f = partsFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(options.locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      // An empty string is an invalid IANA zone and throws; treat it as "unset".
      timeZone: timeZone || undefined,
    });
    partsFormatters.set(key, f);
  }

  const parts: DateParts = { weekday: "", day: "", month: "", year: "" };
  for (const part of f.formatToParts(date)) {
    if (part.type in parts) {
      parts[part.type as keyof DateParts] = part.value;
    }
  }
  return parts;
}

type DurationFormatCtor = new (
  locale: string | undefined,
  options: { style: "narrow" },
) => { format(duration: { hours?: number; minutes?: number }): string };

const durationFormatters = new Map<string, InstanceType<DurationFormatCtor>>();

export function formatDuration(minutes: number, locale: string): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const DurationFormat = (Intl as { DurationFormat?: DurationFormatCtor })
    .DurationFormat;
  if (DurationFormat) {
    let formatter = durationFormatters.get(locale);
    if (!formatter) {
      formatter = new DurationFormat(locale, { style: "narrow" });
      durationFormatters.set(locale, formatter);
    }
    return formatter.format({ hours, minutes: mins });
  }
  if (hours && mins) {
    return `${hours}h ${mins}m`;
  }
  if (hours) {
    return `${hours}h`;
  }
  return `${mins}m`;
}

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

// Largest-first; each entry is how many of the unit make up the next one.
const DIVISIONS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.34524],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

export function formatRelativeTime(value: DateInput, locale: string): string {
  let rtf = relativeFormatters.get(locale);
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    relativeFormatters.set(locale, rtf);
  }

  let amount = (toDate(value).getTime() - Date.now()) / 1000;
  for (const [unit, perNext] of DIVISIONS) {
    if (Math.abs(amount) < perNext) {
      return rtf.format(Math.round(amount), unit);
    }
    amount /= perNext;
  }
  return rtf.format(Math.round(amount), "year");
}

/** A whole number of calendar days from today: "tomorrow", "in 3 days", "in 2 weeks". */
export function formatRelativeDays(days: number, locale: string): string {
  let rtf = relativeFormatters.get(locale);
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    relativeFormatters.set(locale, rtf);
  }
  if (Math.abs(days) < 7) {
    return rtf.format(days, "day");
  }
  if (Math.abs(days) < 30) {
    return rtf.format(Math.round(days / 7), "week");
  }
  if (Math.abs(days) < 365) {
    return rtf.format(Math.round(days / 30.4369), "month");
  }
  return rtf.format(Math.round(days / 365.2425), "year");
}
