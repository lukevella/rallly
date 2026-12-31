import { afterEach, describe, expect, it } from "vitest";
import type { DateTimeOption } from "./types";
import {
  busyBlocksOn,
  busyEventsToEvents,
  busyTimesToFloating,
  DURATION_CAP_MINUTES,
  dateToFloating,
  durationMinutes,
  eventId,
  floatingToDate,
  floatingToInstant,
  instantToFloating,
  isDuplicate,
  optionsToEvents,
  pastEndIn,
  skippedMinuteRanges,
  slotToTimeOption,
  startExistsIn,
  weekQueryPeriod,
} from "./week-calendar-utils";

const d = floatingToDate;

const calendar = { id: "work", name: "Work", color: "#0b8043" };

describe("eventId", () => {
  it("is stable and distinct per option identity", () => {
    const slot: DateTimeOption = {
      type: "timeSlot",
      start: "2026-07-21T14:00:00",
      end: "2026-07-21T15:00:00",
    };
    expect(eventId(slot)).toBe(eventId({ ...slot }));
    expect(eventId(slot)).not.toBe(
      eventId({ type: "date", date: "2026-07-21" }),
    );
  });
});

// The picker must not depend on the browser's zone. Each case runs with the
// process in a DST zone and in one without, across both 2026/27 US changes.
const originalTimeZone = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTimeZone;
});

describe.each([
  ["America/Chicago", 360],
  ["Asia/Kathmandu", -345],
])("with the browser in %s", (browserTimeZone, novemberOffset) => {
  const useBrowserTimeZone = () => {
    process.env.TZ = browserTimeZone;
    expect(new Date(2026, 10, 3).getTimezoneOffset()).toBe(novemberOffset);
  };

  it.each([
    "2026-11-01T10:00:00",
    "2026-11-03T10:00:00",
    "2027-03-14T10:00:00",
  ])("round trips the 10:00 slot on %s unchanged", (start) => {
    useBrowserTimeZone();
    const end = start.replace("T10:", "T11:");
    const [event] = optionsToEvents([{ type: "timeSlot", start, end }]);
    expect(event.start.toISOString()).toBe(`${start}.000Z`);
    expect(slotToTimeOption(event.start, event.end)).toEqual({
      type: "timeSlot",
      start,
      end,
    });
    expect(durationMinutes(event.start, event.end)).toBe(60);
  });

  it("maps a date option to a 24 hour all-day event", () => {
    useBrowserTimeZone();
    const [event] = optionsToEvents([{ type: "date", date: "2026-11-01" }]);
    expect(event.allDay).toBe(true);
    expect(event.start).toEqual(d("2026-11-01T00:00:00"));
    expect(event.end).toEqual(d("2026-11-02T00:00:00"));
  });
});

describe("instantToFloating / floatingToInstant", () => {
  it("puts the viewer's clock on the floating grid and back", () => {
    const instant = new Date("2026-11-03T16:00:00Z");
    const floating = instantToFloating(instant, "America/Chicago");
    expect(floating).toEqual(d("2026-11-03T10:00:00"));
    expect(floatingToInstant(floating, "America/Chicago")).toEqual(instant);
  });
});

describe("startExistsIn", () => {
  const slot = (start: string, end: string) =>
    ({ type: "timeSlot", start, end }) as const;

  it("rejects a slot that starts in a skipped hour of the poll's zone", () => {
    expect(
      startExistsIn(
        slot("2027-03-14T02:00:00", "2027-03-14T03:00:00"),
        "America/Chicago",
      ),
    ).toBe(false);
  });

  it("accepts a slot that runs into the skipped hour", () => {
    expect(
      startExistsIn(
        slot("2027-03-14T01:30:00", "2027-03-14T02:30:00"),
        "America/Chicago",
      ),
    ).toBe(true);
  });

  it("accepts the same start in a poll zone without that change", () => {
    expect(
      startExistsIn(
        slot("2027-03-14T02:00:00", "2027-03-14T03:00:00"),
        "Asia/Kathmandu",
      ),
    ).toBe(true);
  });

  it("accepts a slot in the repeated fall back hour", () => {
    expect(
      startExistsIn(
        slot("2026-11-01T01:00:00", "2026-11-01T02:00:00"),
        "America/Chicago",
      ),
    ).toBe(true);
  });
});

describe("isDuplicate", () => {
  const existing: DateTimeOption[] = [
    {
      type: "timeSlot",
      start: "2026-07-21T14:00:00",
      end: "2026-07-21T15:00:00",
    },
  ];
  it("detects an identical start+end", () => {
    expect(
      isDuplicate(existing, {
        type: "timeSlot",
        start: "2026-07-21T14:00:00",
        end: "2026-07-21T15:00:00",
      }),
    ).toBe(true);
  });
  it("allows a different end", () => {
    expect(
      isDuplicate(existing, {
        type: "timeSlot",
        start: "2026-07-21T14:00:00",
        end: "2026-07-21T16:00:00",
      }),
    ).toBe(false);
  });
});

describe("durationMinutes / cap", () => {
  it("computes minute difference", () => {
    expect(
      durationMinutes(d("2026-07-21T14:00:00"), d("2026-07-21T15:30:00")),
    ).toBe(90);
  });
  it("cap is 24h", () => {
    expect(DURATION_CAP_MINUTES).toBe(1440);
  });
});

describe("pastEndIn", () => {
  const pastEnd = (instant: string, timeZone: string) =>
    pastEndIn(new Date(instant), timeZone).toISOString().slice(0, 19);

  it("is the current time on the zone's clock", () => {
    expect(pastEnd("2026-12-16T18:20:30.500Z", "Asia/Tokyo")).toBe(
      "2026-12-17T03:20:30",
    );
  });

  it("is the current time when a repeated hour first occurs", () => {
    expect(pastEnd("2026-11-01T05:15:00Z", "America/New_York")).toBe(
      "2026-11-01T01:15:00",
    );
  });

  it("is the end of a repeated hour when it occurs again", () => {
    expect(pastEnd("2026-11-01T06:00:00Z", "America/New_York")).toBe(
      "2026-11-01T02:00:00",
    );
    expect(pastEnd("2026-11-01T06:15:30Z", "America/New_York")).toBe(
      "2026-11-01T02:00:00",
    );
    expect(pastEnd("2026-11-01T07:00:00Z", "America/New_York")).toBe(
      "2026-11-01T02:00:00",
    );
  });
});

describe("skippedMinuteRanges", () => {
  it("finds the hour Chicago skips when it springs forward", () => {
    expect(skippedMinuteRanges("2027-03-14", "America/Chicago")).toEqual([
      [120, 180],
    ]);
  });

  it("finds a half hour change", () => {
    expect(skippedMinuteRanges("2026-10-04", "Australia/Lord_Howe")).toEqual([
      [120, 150],
    ]);
  });

  it("is empty when clocks fall back or don't change", () => {
    expect(skippedMinuteRanges("2026-11-01", "America/Chicago")).toEqual([]);
    expect(skippedMinuteRanges("2027-03-15", "America/Chicago")).toEqual([]);
    expect(skippedMinuteRanges("2027-03-14", "Asia/Kathmandu")).toEqual([]);
  });
});

describe("weekQueryPeriod", () => {
  it("covers the grid's week and a day around it in the poll's time zone", () => {
    // 20:00 on Saturday in Los Angeles is Sunday in UTC.
    expect(
      weekQueryPeriod(new Date("2026-07-12T03:00:00Z"), {
        weekStart: 0,
        viewerTimeZone: "America/Los_Angeles",
        gridTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({
      start: new Date("2026-07-03T15:00:00Z"),
      end: new Date("2026-07-12T15:00:00Z"),
    });
  });

  it("starts on the viewer's first day of the week", () => {
    expect(
      weekQueryPeriod(new Date("2026-07-12T12:00:00Z"), {
        weekStart: 1,
        viewerTimeZone: "UTC",
        gridTimeZone: "UTC",
      }).start,
    ).toEqual(new Date("2026-07-05T00:00:00Z"));
  });
});

describe("busyTimesToFloating", () => {
  const toFloating = (start: string, end: string) =>
    busyTimesToFloating(
      [{ start: new Date(start), end: new Date(end), calendar }],
      "America/New_York",
    ).map((time) => [dateToFloating(time.start), dateToFloating(time.end)]);

  it("reads the time on the grid's clock", () => {
    expect(toFloating("2026-07-01T13:00:00Z", "2026-07-01T14:00:00Z")).toEqual([
      ["2026-07-01T09:00:00", "2026-07-01T10:00:00"],
    ]);
  });

  // Clocks in New York read 01:00 to 02:00 twice on November 1, 2026.
  it("covers the first occurrence of an hour that repeats", () => {
    // 01:30 the first time to 01:15 the second time.
    expect(toFloating("2026-11-01T05:30:00Z", "2026-11-01T06:15:00Z")).toEqual([
      ["2026-11-01T01:30:00", "2026-11-01T02:00:00"],
    ]);
  });

  it("leaves out a time that is only in the second occurrence", () => {
    expect(toFloating("2026-11-01T06:15:00Z", "2026-11-01T06:45:00Z")).toEqual(
      [],
    );
  });

  it("keeps the dates of an all-day event", () => {
    const event = {
      title: "Holiday",
      dates: { start: "2026-07-01", end: "2026-07-02" },
    };
    // Midnight to midnight in Tokyo.
    const [time] = busyTimesToFloating(
      [
        {
          start: new Date("2026-06-30T15:00:00Z"),
          end: new Date("2026-07-01T15:00:00Z"),
          calendar,
          event,
        },
      ],
      "America/New_York",
    );
    expect(time).toEqual({
      start: d("2026-07-01T00:00:00"),
      end: d("2026-07-02T00:00:00"),
      calendar,
      event,
    });
  });
});

describe("busyEventsToEvents", () => {
  const time = {
    start: d("2026-07-01T09:00:00"),
    end: d("2026-07-01T10:00:00"),
    calendar,
  };

  it("shows only the times that carry an event", () => {
    const event = { title: "Standup", dates: null };
    expect(busyEventsToEvents([time, { ...time, event }])).toEqual([
      expect.objectContaining({
        start: time.start,
        end: time.end,
        title: "Standup",
        color: "#0b8043",
        allDay: false,
        static: true,
      }),
    ]);
  });

  it("gives events at the same time their own ids", () => {
    const event = { title: null, dates: null };
    const ids = busyEventsToEvents([
      { ...time, event },
      { ...time, event },
    ]).map(({ id }) => id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("busyBlocksOn", () => {
  const day = new Date("2026-07-01T00:00:00Z");
  const busy = (start: string, end: string, id = calendar.id) => ({
    start: new Date(`2026-07-${start}:00Z`),
    end: new Date(`2026-07-${end}:00Z`),
    calendar: { ...calendar, id },
  });

  it("cuts a time that crosses midnight", () => {
    const times = [busy("01T23:00", "02T01:00")];
    const rangesOn = (date: string) =>
      busyBlocksOn(new Date(date), times).map(({ start, end }) => [start, end]);
    expect(rangesOn("2026-07-01")).toEqual([[1380, 1440]]);
    expect(rangesOn("2026-07-02")).toEqual([[0, 60]]);
    expect(rangesOn("2026-07-03")).toEqual([]);
  });

  it("gives times that overlap a lane each, and the rest the full width", () => {
    const blocks = busyBlocksOn(day, [
      busy("01T13:00", "01T14:00", "a"),
      busy("01T09:00", "01T10:00", "a"),
      busy("01T09:30", "01T12:00", "b"),
      // Reuses the lane that is free again, next to the time it overlaps.
      busy("01T10:00", "01T11:00", "c"),
    ]);
    expect(
      blocks.map(({ calendar, lane, lanes }) => [calendar.id, lane, lanes]),
    ).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
      ["c", 0, 2],
      ["a", 0, 1],
    ]);
  });
});
