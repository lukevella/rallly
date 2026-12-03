import { describe, expect, it } from "vitest";
import {
  createGoogleCalendarUrl,
  createIcsFile,
  formatMeetingText,
} from "./calendar";

const event = {
  title: "Meeting",
  description: "London: 2:00 PM\nNew York: 9:00 AM",
  url: "https://rallly.co/tools/time-zone-meeting-planner?p=london",
  start: new Date("2026-12-02T14:00:00Z"),
  end: new Date("2026-12-02T15:00:00Z"),
};

describe("createGoogleCalendarUrl", () => {
  it("builds a template link with UTC dates", () => {
    const url = new URL(createGoogleCalendarUrl(event));
    expect(url.origin + url.pathname).toBe(
      "https://calendar.google.com/calendar/render",
    );
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe("Meeting");
    expect(url.searchParams.get("dates")).toBe(
      "20261202T140000Z/20261202T150000Z",
    );
    expect(url.searchParams.get("details")).toBe(
      `${event.description}\n\n${event.url}`,
    );
  });
});

describe("createIcsFile", () => {
  const ics = createIcsFile({ ...event, uid: "abc", now: event.start });
  const lines = ics.split("\r\n");

  it("uses CRLF and wraps one event", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("BEGIN:VEVENT");
    expect(lines.at(-2)).toBe("END:VCALENDAR");
    expect(lines.at(-1)).toBe("");
  });

  it("writes UTC start and end", () => {
    expect(lines).toContain("DTSTART:20261202T140000Z");
    expect(lines).toContain("DTEND:20261202T150000Z");
    expect(lines).toContain("UID:abc@rallly.co");
  });

  it("escapes text values", () => {
    const out = createIcsFile({
      ...event,
      title: "Plan; review, sync\\",
      uid: "abc",
      now: event.start,
    });
    expect(out).toContain("SUMMARY:Plan\\; review\\, sync\\\\");
    expect(out).toContain("DESCRIPTION:London: 2:00 PM\\nNew York: 9:00 AM");
  });

  it("folds lines longer than 75 octets", () => {
    const out = createIcsFile({
      ...event,
      description: "é".repeat(100),
      uid: "abc",
      now: event.start,
    });
    for (const line of out.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(out.replace(/\r\n /g, "")).toContain(
      `DESCRIPTION:${"é".repeat(100)}`,
    );
  });
});

describe("formatMeetingText", () => {
  const text = formatMeetingText({
    locale: "en-US",
    cities: [
      { name: "London", timeZone: "Europe/London" },
      { name: "New York", timeZone: "America/New_York" },
      { name: "Tokyo", timeZone: "Asia/Tokyo" },
    ],
    start: new Date("2026-12-03T12:00:00Z"),
    end: new Date("2026-12-03T13:00:00Z"),
    durationMinutes: 60,
    labels: {
      meetingTime: "Meeting time: {time}",
      duration: "Duration: {duration}",
    },
  });
  const lines = text.split("\n");

  it("leads with the start time in the first city and the duration", () => {
    expect(lines[0]).toBe("Meeting time: Thu, Dec 3, 12:00 PM (London)");
    expect(lines[1]).toBe("Duration: 1 hour");
  });

  it("lists each city with its range, offset and zone", () => {
    expect(lines[2]).toMatch(
      /^London: Thursday, December 3, 12:00\s?–\s?1:00\sPM \(UTC\+0, Europe\/London\)$/,
    );
    expect(lines[3]).toMatch(
      /^New York: Thursday, December 3, 7:00\s?–\s?8:00\sAM \(UTC−5, America\/New_York\)$/,
    );
    expect(lines[4]).toMatch(
      /^Tokyo: Thursday, December 3, 9:00\s?–\s?10:00\sPM \(UTC\+9, Asia\/Tokyo\)$/,
    );
  });

  it("uses minutes for durations that are not whole hours", () => {
    const short = formatMeetingText({
      locale: "en-US",
      cities: [{ name: "London", timeZone: "Europe/London" }],
      start: new Date("2026-12-03T12:00:00Z"),
      end: new Date("2026-12-03T13:15:00Z"),
      durationMinutes: 75,
      labels: { meetingTime: "{time}", duration: "{duration}" },
    });
    expect(short.split("\n")[1]).toBe("75 minutes");
  });

  it("follows an explicit 24 hour clock", () => {
    const text = formatMeetingText({
      locale: "en-US",
      cities: [{ name: "London", timeZone: "Europe/London" }],
      start: new Date("2026-12-03T14:00:00Z"),
      end: new Date("2026-12-03T15:00:00Z"),
      durationMinutes: 60,
      hour12: false,
      labels: { meetingTime: "{time}", duration: "{duration}" },
    });
    expect(text.split("\n")[0]).toBe("Thu, Dec 3, 14:00 (London)");
  });
});
