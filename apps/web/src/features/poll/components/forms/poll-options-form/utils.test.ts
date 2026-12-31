import { afterEach, describe, expect, it } from "vitest";
import { busyTimesQuerySchema } from "@/features/calendars/busy-times/schema";
import {
  conflictingCalendars,
  hasConflict,
  isPickingAllDay,
  optionMonthPeriods,
  resolvePickedTime,
  toPollTimeZones,
} from "./utils";

describe("resolvePickedTime", () => {
  const originalTimeZone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTimeZone;
  });

  it("keeps a start time on its day", () => {
    expect(
      resolvePickedTime({ value: "2027-03-14T12:00:00", time: "09:45" }),
    ).toBe("2027-03-14T09:45:00");
  });

  it.each([
    "America/Chicago",
    "Asia/Kathmandu",
  ])("rejects start times the poll zone skips whatever the browser's zone (%s)", (browserTimeZone) => {
    process.env.TZ = browserTimeZone;
    expect(
      resolvePickedTime({
        value: "2027-03-14T12:00:00",
        time: "02:30",
        timeZone: "America/Chicago",
      }),
    ).toBeNull();
    expect(
      resolvePickedTime({
        value: "2027-03-14T12:00:00",
        time: "03:00",
        timeZone: "America/Chicago",
      }),
    ).toBe("2027-03-14T03:00:00");
    expect(
      resolvePickedTime({
        value: "2027-03-14T12:00:00",
        time: "02:30",
        timeZone: "Asia/Kathmandu",
      }),
    ).toBe("2027-03-14T02:30:00");
  });

  it("accepts any start time for a poll without a zone", () => {
    expect(
      resolvePickedTime({ value: "2027-03-14T12:00:00", time: "02:30" }),
    ).toBe("2027-03-14T02:30:00");
  });

  it("keeps the current value even when the zone skips it", () => {
    expect(
      resolvePickedTime({
        value: "2027-03-14T02:30:00",
        time: "02:30",
        timeZone: "America/Chicago",
      }),
    ).toBe("2027-03-14T02:30:00");
  });

  it("puts an end time later the same day after the start", () => {
    expect(
      resolvePickedTime({
        value: "2027-03-14T10:00:00",
        time: "02:30",
        after: "2027-03-14T01:30:00",
        timeZone: "America/Chicago",
      }),
    ).toBe("2027-03-14T02:30:00");
  });

  it("keeps a start time's seconds so restoring it restores the timestamp", () => {
    expect(
      resolvePickedTime({ value: "2027-03-15T09:07:30", time: "09:08" }),
    ).toBe("2027-03-15T09:08:30");
    expect(
      resolvePickedTime({ value: "2027-03-15T09:08:30", time: "09:07" }),
    ).toBe("2027-03-15T09:07:30");
  });

  it("rolls an end equal to a start saved without seconds to the next day", () => {
    expect(
      resolvePickedTime({
        value: "2027-03-01T10:00",
        time: "09:00",
        after: "2027-03-01T09:00",
      }),
    ).toBe("2027-03-02T09:00:00");
  });

  it("keeps an end time a whole number of minutes after a start with seconds", () => {
    expect(
      resolvePickedTime({
        value: "2027-03-15T10:00:30",
        time: "10:00",
        after: "2027-03-15T09:00:30",
      }),
    ).toBe("2027-03-15T10:00:30");
  });

  it("rolls an end time at or before the start over to the next day", () => {
    expect(
      resolvePickedTime({
        value: "2026-11-03T23:30:00",
        time: "01:00",
        after: "2026-11-03T23:00:00",
      }),
    ).toBe("2026-11-04T01:00:00");
    expect(
      resolvePickedTime({
        value: "2026-11-03T23:30:00",
        time: "23:00",
        after: "2026-11-03T23:00:00",
      }),
    ).toBe("2026-11-04T23:00:00");
    expect(
      resolvePickedTime({
        value: "2026-12-31T23:30:00",
        time: "00:30",
        after: "2026-12-31T23:00:00",
      }),
    ).toBe("2027-01-01T00:30:00");
  });
});

describe("toPollTimeZones", () => {
  const timeSlot = {
    type: "timeSlot" as const,
    start: "2027-03-01T09:00",
    end: "2027-03-01T10:00",
  };

  it("keeps both zones of a time poll", () => {
    expect(
      toPollTimeZones({
        options: [timeSlot],
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
      }),
    ).toEqual({ timeZone: "Europe/London", displayTimeZone: "Europe/London" });
  });

  it("stores no zones for an all-day poll", () => {
    expect(
      toPollTimeZones({
        options: [{ type: "date", date: "2027-03-01" }],
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
      }),
    ).toEqual({ timeZone: null, displayTimeZone: null });
  });
});

describe("isPickingAllDay", () => {
  it("goes by the duration until something is picked", () => {
    expect(isPickingAllDay({ options: [], duration: 0 })).toBe(true);
    expect(isPickingAllDay({ options: [], duration: 60 })).toBe(false);
  });

  it("goes by the options once there are some", () => {
    expect(
      isPickingAllDay({
        options: [{ type: "date", date: "2027-01-05" }],
        duration: 60,
      }),
    ).toBe(true);
    expect(
      isPickingAllDay({
        options: [
          {
            type: "timeSlot",
            start: "2027-01-05T09:00:00",
            end: "2027-01-05T10:00:00",
          },
        ],
        duration: 0,
      }),
    ).toBe(false);
  });
});

describe("optionMonthPeriods", () => {
  const slot = (start: string, end: string) => ({
    type: "timeSlot" as const,
    start,
    end,
  });

  it("covers each month and an hour more once, in the poll's zone", () => {
    expect(
      optionMonthPeriods(
        [
          slot("2027-01-12T09:00:00", "2027-01-12T10:00:00"),
          slot("2026-12-24T09:00:00", "2026-12-24T10:00:00"),
          slot("2026-12-25T09:00", "2026-12-25T10:00"),
        ],
        "America/New_York",
      ),
    ).toEqual([
      {
        start: new Date("2026-12-01T05:00:00Z"),
        end: new Date("2027-01-01T06:00:00Z"),
      },
      {
        start: new Date("2027-01-01T05:00:00Z"),
        end: new Date("2027-02-01T06:00:00Z"),
      },
    ]);
  });

  it("covers both months of a slot that runs past midnight", () => {
    expect(
      optionMonthPeriods(
        [slot("2027-01-31T23:00:00", "2027-02-01T01:00:00")],
        "UTC",
      ),
    ).toHaveLength(2);
  });

  it("stays within one request when clocks go back in a long month", () => {
    const [period] = optionMonthPeriods(
      [slot("2027-10-12T09:00:00", "2027-10-12T10:00:00")],
      "Europe/London",
    );
    expect(
      busyTimesQuerySchema.safeParse({ ...period, timeZone: "Europe/London" })
        .success,
    ).toBe(true);
  });
});

const calendar = { id: "work", name: "Work", color: null };

describe("hasConflict when clocks go back", () => {
  const zones = {
    timeZone: "America/New_York",
    viewerTimeZone: "America/New_York",
  };
  const slot = (start: string, end: string) => ({
    type: "timeSlot" as const,
    start: `2026-11-01T${start}:00`,
    end: `2026-11-01T${end}:00`,
  });
  const busy = (start: string, end: string) => [
    {
      start: new Date(`2026-11-01T${start}:00Z`),
      end: new Date(`2026-11-01T${end}:00Z`),
      calendar,
    },
  ];

  it("sees a busy time in the second of the repeated hours", () => {
    expect(
      hasConflict(slot("01:00", "02:30"), {
        busyTimes: busy("06:15", "06:45"),
        ...zones,
        now: new Date("2026-10-01T00:00:00Z"),
      }),
    ).toBe(true);
  });

  it("ignores an option that ended the first time round", () => {
    const option = slot("01:30", "01:45");
    const busyTimes = busy("05:30", "05:45");
    expect(
      hasConflict(option, {
        busyTimes,
        ...zones,
        now: new Date("2026-11-01T05:40:00Z"),
      }),
    ).toBe(true);
    // Clocks read 1:15 again.
    expect(
      hasConflict(option, {
        busyTimes,
        ...zones,
        now: new Date("2026-11-01T06:15:00Z"),
      }),
    ).toBe(false);
  });
});

describe("hasConflict when clocks spring forward", () => {
  // 1:30 to 3:30 on the clock is an hour long, but is saved as two hours.
  const option = {
    type: "timeSlot" as const,
    start: "2027-03-14T01:30:00",
    end: "2027-03-14T03:30:00",
  };
  const viewerTimeZone = "America/New_York";
  const now = new Date("2027-03-01T00:00:00Z");
  const busyTimes = [
    {
      start: new Date("2027-03-14T08:00:00Z"),
      end: new Date("2027-03-14T08:15:00Z"),
      calendar,
    },
  ];

  it("covers the whole duration a poll with a zone is saved with", () => {
    expect(
      hasConflict(option, {
        busyTimes,
        timeZone: "America/New_York",
        viewerTimeZone,
        now,
      }),
    ).toBe(true);
  });

  it("ends a floating poll's option at the time on the clock", () => {
    expect(
      hasConflict(option, {
        busyTimes,
        timeZone: undefined,
        viewerTimeZone,
        now,
      }),
    ).toBe(false);
  });
});

describe("conflictingCalendars", () => {
  it("names each calendar with a time during the option once", () => {
    const at = (time: string) => new Date(`2027-01-05T${time}:00Z`);
    const home = { id: "home", name: "Home", color: "#0b8043" };
    expect(
      conflictingCalendars(
        {
          type: "timeSlot",
          start: "2027-01-05T09:00:00",
          end: "2027-01-05T10:00:00",
        },
        {
          busyTimes: [
            { start: at("09:00"), end: at("09:15"), calendar },
            { start: at("09:30"), end: at("09:45"), calendar },
            { start: at("09:30"), end: at("11:00"), calendar: home },
            {
              start: at("10:00"),
              end: at("11:00"),
              calendar: { ...home, id: "later" },
            },
          ],
          timeZone: "UTC",
          viewerTimeZone: "UTC",
          now: new Date("2027-01-01T00:00:00Z"),
        },
      ),
    ).toEqual([calendar, home]);
  });
});
