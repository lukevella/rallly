import { formatUtcOffset, getOffsetMinutes } from "./time";

type CalendarEvent = {
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
};

function formatUtc(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

export function createGoogleCalendarUrl(event: CalendarEvent) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${formatUtc(event.start)}/${formatUtc(event.end)}`,
    details: `${event.description}\n\n${event.url}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** RFC 5545 folding: at most 75 octets per line, continuation lines start with a space */
function foldLine(line: string) {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const charSize = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + charSize > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += charSize;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function createIcsFile(
  event: CalendarEvent & { uid: string; now: Date },
) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Rallly//Time zone meeting planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}@rallly.co`,
    `DTSTAMP:${formatUtc(event.now)}`,
    `DTSTART:${formatUtc(event.start)}`,
    `DTEND:${formatUtc(event.end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    `URL:${event.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

function formatDuration(locale: string, minutes: number) {
  const hours = minutes % 60 === 0;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: hours ? "hour" : "minute",
    unitDisplay: "long",
  }).format(hours ? minutes / 60 : minutes);
}

/** Plain text summary: the start in the first city, the duration, then every city's range */
export function formatMeetingText({
  locale,
  cities,
  start,
  end,
  durationMinutes,
  hour12,
  labels,
}: {
  locale: string;
  cities: { name: string; timeZone: string }[];
  start: Date;
  end: Date;
  durationMinutes: number;
  hour12?: boolean;
  labels: { meetingTime: string; duration: string };
}) {
  const [main] = cities;
  const cycle = hour12 === undefined ? undefined : hour12 ? "h12" : "h23";
  const lines: string[] = [];
  if (main) {
    const headline = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: cycle,
      timeZone: main.timeZone,
    }).format(start);
    lines.push(
      labels.meetingTime.replace("{time}", `${headline} (${main.name})`),
    );
  }
  lines.push(
    labels.duration.replace(
      "{duration}",
      formatDuration(locale, durationMinutes),
    ),
  );
  for (const city of cities) {
    const range = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: cycle,
      timeZone: city.timeZone,
    }).formatRange(start, end);
    const offset = formatUtcOffset(getOffsetMinutes(city.timeZone, start));
    lines.push(`${city.name}: ${range} (${offset}, ${city.timeZone})`);
  }
  return lines.join("\n");
}
