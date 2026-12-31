import { afterEach, describe, expect, it } from "vitest";
import type { TimeOption } from "./types";
import {
  getNextTimeOption,
  isPickingAllDay,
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

describe("getNextTimeOption", () => {
  const slot = (start: string, end: string): TimeOption => ({
    type: "timeSlot",
    start,
    end,
  });
  const next = (options: TimeOption[], duration = 60) =>
    getNextTimeOption({
      options,
      lastOption: options[options.length - 1],
      duration,
    });
  const morning = slot("2026-12-24T09:00:00", "2026-12-24T10:00:00");
  const late = slot("2026-12-24T23:00:00", "2026-12-25T00:00:00");
  const midday = slot("2026-12-24T12:00:00", "2026-12-24T13:00:00");

  it("starts where the last option ends", () => {
    expect(next([morning])).toEqual(
      slot("2026-12-24T10:00:00", "2026-12-24T11:00:00"),
    );
  });

  it("skips a slot that is already an option", () => {
    const early = slot("2026-12-24T08:00:00", "2026-12-24T09:00:00");
    expect(next([morning, early])).toEqual(
      slot("2026-12-24T10:00:00", "2026-12-24T11:00:00"),
    );
  });

  it("starts again from midday when the last option reaches midnight", () => {
    expect(next([late])).toEqual(midday);
    expect(next([midday, late])).toEqual(
      slot("2026-12-24T13:00:00", "2026-12-24T14:00:00"),
    );
  });

  it("fills a day without repeating a slot, then stops", () => {
    const options = [late];
    for (let option = next(options); option; option = next(options)) {
      options.push(option);
    }
    expect(options).toHaveLength(24);
    expect(new Set(options.map(({ start }) => start)).size).toBe(24);
    expect(options.every(({ start }) => start.startsWith("2026-12-24"))).toBe(
      true,
    );
  });
});
