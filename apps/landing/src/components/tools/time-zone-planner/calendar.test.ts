import { describe, expect, it } from "vitest";
import { createGoogleCalendarUrl, createIcsFile } from "./calendar";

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
