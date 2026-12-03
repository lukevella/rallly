import { describe, expect, it } from "vitest";
import {
  formatUtcOffset,
  getLocalParts,
  getOffsetMinutes,
  getRowCells,
  isWithinWorkingHours,
  prefers12Hour,
  zonedMidnight,
  zonedWallTime,
} from "./time";

describe("getOffsetMinutes", () => {
  it("reads whole, negative and fractional offsets", () => {
    expect(
      getOffsetMinutes("Asia/Dubai", new Date("2026-12-02T12:00:00Z")),
    ).toBe(240);
    expect(
      getOffsetMinutes("America/New_York", new Date("2026-07-01T12:00:00Z")),
    ).toBe(-240);
    expect(
      getOffsetMinutes("Asia/Kathmandu", new Date("2026-12-02T12:00:00Z")),
    ).toBe(345);
    expect(getOffsetMinutes("UTC", new Date("2026-12-02T12:00:00Z"))).toBe(0);
  });
});

describe("formatUtcOffset", () => {
  it("formats offsets", () => {
    expect(formatUtcOffset(-300)).toBe("UTC−5");
    expect(formatUtcOffset(330)).toBe("UTC+5:30");
    expect(formatUtcOffset(0)).toBe("UTC+0");
    expect(formatUtcOffset(-210)).toBe("UTC−3:30");
  });
});

describe("zonedMidnight", () => {
  it("finds local midnight", () => {
    expect(zonedMidnight("2026-12-02", "Asia/Dubai").toISOString()).toBe(
      "2026-12-01T20:00:00.000Z",
    );
    expect(zonedMidnight("2026-12-02", "America/New_York").toISOString()).toBe(
      "2026-12-02T05:00:00.000Z",
    );
  });

  it("handles a daylight saving day with 23 hours", () => {
    const s = zonedMidnight("2026-03-08", "America/New_York");
    const e = zonedMidnight("2026-03-09", "America/New_York");
    expect((e.getTime() - s.getTime()) / 3_600_000).toBe(23);
    const cells = getRowCells("America/New_York", s, e);
    expect(cells).toHaveLength(23);
    expect(cells.map((c) => c.hour)).not.toContain(2);
  });
});

describe("getRowCells", () => {
  it("lines up whole hour zones", () => {
    const s = zonedMidnight("2026-12-02", "Asia/Dubai");
    const e = zonedMidnight("2026-12-03", "Asia/Dubai");
    const cells = getRowCells("Europe/London", s, e);
    expect(cells).toHaveLength(24);
    expect(cells[0]).toEqual({ offsetMinutes: 0, hour: 20 });
  });

  it("shifts fractional zones by part of a cell", () => {
    const s = zonedMidnight("2026-12-02", "Europe/London");
    const e = zonedMidnight("2026-12-03", "Europe/London");
    const cells = getRowCells("Asia/Kolkata", s, e);
    expect(cells[0]?.offsetMinutes).toBe(-30);
    expect(cells).toHaveLength(25);
  });
});

describe("isWithinWorkingHours", () => {
  it("checks the slot against 9 to 17 local", () => {
    expect(
      isWithinWorkingHours(
        "Europe/London",
        new Date("2026-12-02T13:00:00Z"),
        60,
      ),
    ).toBe(true);
    expect(
      isWithinWorkingHours(
        "Europe/London",
        new Date("2026-12-02T16:00:00Z"),
        60,
      ),
    ).toBe(true);
    expect(
      isWithinWorkingHours(
        "Europe/London",
        new Date("2026-12-02T16:30:00Z"),
        60,
      ),
    ).toBe(false);
    expect(
      isWithinWorkingHours(
        "Europe/London",
        new Date("2026-12-02T23:30:00Z"),
        60,
      ),
    ).toBe(false);
    expect(
      isWithinWorkingHours(
        "Asia/Kolkata",
        new Date("2026-12-02T03:30:00Z"),
        60,
      ),
    ).toBe(true);
  });
});

describe("getLocalParts", () => {
  it("reports minutes and day difference from the anchor date", () => {
    expect(
      getLocalParts(
        "America/New_York",
        new Date("2026-12-02T03:00:00Z"),
        "2026-12-02",
      ),
    ).toEqual({ minutes: 22 * 60, dayDelta: -1 });
    expect(
      getLocalParts(
        "Asia/Tokyo",
        new Date("2026-12-02T16:00:00Z"),
        "2026-12-02",
      ),
    ).toEqual({ minutes: 60, dayDelta: 1 });
  });
});

describe("zonedWallTime", () => {
  it("keeps the wall clock time across daylight saving changes", () => {
    expect(
      zonedWallTime("2026-12-02", 840, "Europe/London").toISOString(),
    ).toBe("2026-12-02T14:00:00.000Z");
    expect(
      zonedWallTime("2026-03-29", 840, "Europe/London").toISOString(),
    ).toBe("2026-03-29T13:00:00.000Z");
  });

  it("reaches the last hour of a 25 hour day", () => {
    expect(
      zonedWallTime("2026-11-01", 1380, "America/New_York").toISOString(),
    ).toBe("2026-11-02T04:00:00.000Z");
  });

  it("moves a time in the spring forward gap later, as RFC 5545 does", () => {
    // 02:30 does not exist in New York on 2026-03-08; read it with the
    // offset before the gap, which lands on 03:30 EDT
    expect(
      zonedWallTime("2026-03-08", 150, "America/New_York").toISOString(),
    ).toBe("2026-03-08T07:30:00.000Z");
    expect(zonedWallTime("2026-03-29", 90, "Europe/London").toISOString()).toBe(
      "2026-03-29T01:30:00.000Z",
    );
  });

  it("takes the first of a repeated time", () => {
    // 01:30 happens twice in New York on 2026-11-01; EDT comes first
    expect(
      zonedWallTime("2026-11-01", 90, "America/New_York").toISOString(),
    ).toBe("2026-11-01T05:30:00.000Z");
  });
});

describe("prefers12Hour", () => {
  it("follows the locale's clock", () => {
    expect(prefers12Hour("en-US")).toBe(true);
    expect(prefers12Hour("en-GB")).toBe(false);
    expect(prefers12Hour("de")).toBe(false);
  });
});
