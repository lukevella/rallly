import { describe, expect, it } from "vitest";
import {
  getOptionPeriod,
  getScheduledEventTimes,
  resolveNotifyParticipantIds,
} from "./utils";

describe("getScheduledEventTimes", () => {
  it("keeps the poll's time zone on timed events", () => {
    const result = getScheduledEventTimes({
      startTime: new Date("2026-03-23T14:00:00Z"),
      duration: 60,
      timeZone: "America/Toronto",
    });
    expect(result).toEqual({
      allDay: false,
      start: new Date("2026-03-23T14:00:00Z"),
      end: new Date("2026-03-23T15:00:00Z"),
      timeZone: "America/Toronto",
    });
  });

  it("keeps a null time zone on floating timed events", () => {
    const result = getScheduledEventTimes({
      startTime: new Date("2026-03-23T14:00:00Z"),
      duration: 30,
      timeZone: null,
    });
    expect(result.timeZone).toBeNull();
    expect(result.end).toEqual(new Date("2026-03-23T14:30:00Z"));
  });

  it("encodes all-day events from date-only polls as a floating UTC midnight day span", () => {
    const result = getScheduledEventTimes({
      startTime: new Date("2026-03-23T00:00:00Z"),
      duration: 0,
      timeZone: null,
    });
    expect(result).toEqual({
      allDay: true,
      start: new Date("2026-03-23T00:00:00Z"),
      end: new Date("2026-03-24T00:00:00Z"),
      timeZone: null,
    });
  });

  it("drops the poll's time zone from all-day events without shifting a UTC midnight start", () => {
    const result = getScheduledEventTimes({
      startTime: new Date("2026-03-23T00:00:00Z"),
      duration: 0,
      timeZone: "America/Toronto",
    });
    expect(result).toEqual({
      allDay: true,
      start: new Date("2026-03-23T00:00:00Z"),
      end: new Date("2026-03-24T00:00:00Z"),
      timeZone: null,
    });
  });

  it("snaps a legacy zone-midnight all-day option west of UTC to the zone's calendar date", () => {
    // midnight Oct 17 in Chicago = 05:00Z
    const result = getScheduledEventTimes({
      startTime: new Date("2025-10-17T05:00:00Z"),
      duration: 0,
      timeZone: "America/Chicago",
    });
    expect(result).toEqual({
      allDay: true,
      start: new Date("2025-10-17T00:00:00Z"),
      end: new Date("2025-10-18T00:00:00Z"),
      timeZone: null,
    });
  });

  it("snaps a legacy zone-midnight all-day option east of UTC to the zone's calendar date", () => {
    // midnight Oct 17 in Tokyo = Oct 16 15:00Z
    const result = getScheduledEventTimes({
      startTime: new Date("2025-10-16T15:00:00Z"),
      duration: 0,
      timeZone: "Asia/Tokyo",
    });
    expect(result).toEqual({
      allDay: true,
      start: new Date("2025-10-17T00:00:00Z"),
      end: new Date("2025-10-18T00:00:00Z"),
      timeZone: null,
    });
  });
});

describe("resolveNotifyParticipantIds", () => {
  const participants = [
    { id: "a", email: "a@example.com" },
    { id: "b", email: null },
    { id: "c", email: "c@example.com" },
  ];

  it("notifies nobody with none", () => {
    expect(
      resolveNotifyParticipantIds({ notify: { mode: "none" }, participants }),
    ).toEqual([]);
  });

  it("notifies every participant with an email with all", () => {
    expect(
      resolveNotifyParticipantIds({ notify: { mode: "all" }, participants }),
    ).toEqual(["a", "c"]);
  });

  it("keeps the selected participants that have an email", () => {
    expect(
      resolveNotifyParticipantIds({
        notify: { mode: "selected", participantIds: ["b", "c", "c"] },
        participants,
      }),
    ).toEqual(["c"]);
  });

  it("refuses an id that is not a participant", () => {
    expect(
      resolveNotifyParticipantIds({
        notify: { mode: "selected", participantIds: ["a", "z"] },
        participants,
      }),
    ).toBeNull();
  });
});

describe("getOptionPeriod", () => {
  it("keeps the instants of a time in the poll's zone", () => {
    expect(
      getOptionPeriod({
        startTime: new Date("2026-03-23T14:00:00Z"),
        duration: 60,
        timeZone: "America/Toronto",
        viewerTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({
      start: new Date("2026-03-23T14:00:00Z"),
      end: new Date("2026-03-23T15:00:00Z"),
    });
  });

  it("reads a floating time on the viewer's clock", () => {
    expect(
      getOptionPeriod({
        startTime: new Date("2026-03-23T14:00:00Z"),
        duration: 60,
        timeZone: null,
        viewerTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({
      start: new Date("2026-03-23T05:00:00Z"),
      end: new Date("2026-03-23T06:00:00Z"),
    });
  });

  it.each([
    {
      change: "back",
      startTime: "2026-10-25T01:30:00Z",
      start: "2026-10-24T23:30:00Z",
      end: "2026-10-25T02:30:00Z",
    },
    {
      change: "forward",
      startTime: "2026-03-29T01:30:00Z",
      start: "2026-03-29T00:30:00Z",
      end: "2026-03-29T01:30:00Z",
    },
  ])("ends a floating time where the clock reads its end when clocks go $change", ({
    startTime,
    start,
    end,
  }) => {
    expect(
      getOptionPeriod({
        startTime: new Date(startTime),
        duration: 120,
        timeZone: null,
        viewerTimeZone: "Europe/Berlin",
      }),
    ).toEqual({ start: new Date(start), end: new Date(end) });
  });

  it("covers the viewer's whole day, also when the clocks change", () => {
    expect(
      getOptionPeriod({
        startTime: new Date("2026-03-29T00:00:00Z"),
        duration: 0,
        timeZone: null,
        viewerTimeZone: "Europe/Berlin",
      }),
    ).toEqual({
      start: new Date("2026-03-28T23:00:00Z"),
      end: new Date("2026-03-29T22:00:00Z"),
    });
  });
});
