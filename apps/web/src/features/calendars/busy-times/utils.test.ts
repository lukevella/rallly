import { describe, expect, it } from "vitest";
import { isBusyDuring, mergeBusyTimes } from "./utils";

const at = (time: string) => new Date(`2026-07-01T${time}:00Z`);
const calendar = { id: "work", name: "Work", color: null };
const busy = (start: string, end: string) => ({
  start: at(start),
  end: at(end),
  calendar,
});

describe("mergeBusyTimes", () => {
  it("joins times that overlap or touch", () => {
    expect(
      mergeBusyTimes([
        busy("10:30", "11:30"),
        busy("09:00", "10:00"),
        busy("10:00", "11:00"),
      ]),
    ).toEqual([busy("09:00", "11:30")]);
  });

  it("keeps the longer time when one holds another", () => {
    expect(
      mergeBusyTimes([busy("09:00", "12:00"), busy("10:00", "11:00")]),
    ).toEqual([busy("09:00", "12:00")]);
  });

  it("keeps separate times apart", () => {
    expect(
      mergeBusyTimes([busy("13:00", "14:00"), busy("09:00", "10:00")]),
    ).toEqual([busy("09:00", "10:00"), busy("13:00", "14:00")]);
  });

  it("keeps times in different calendars apart", () => {
    const inHome = (start: string, end: string) => ({
      ...busy(start, end),
      calendar: { ...calendar, id: "home" },
    });
    expect(
      mergeBusyTimes([
        busy("09:00", "10:00"),
        inHome("09:30", "10:30"),
        busy("10:00", "11:00"),
      ]),
    ).toEqual([busy("09:00", "11:00"), inHome("09:30", "10:30")]);
  });

  it("leaves events as they are", () => {
    const event = { title: "Standup", dates: null };
    const times = [
      { ...busy("09:00", "10:00"), event },
      { ...busy("09:30", "10:30"), event },
    ];
    expect(mergeBusyTimes([...times, busy("09:00", "11:00")])).toEqual([
      busy("09:00", "11:00"),
      ...times,
    ]);
  });
});

describe("isBusyDuring", () => {
  const period = busy("10:00", "11:00");

  it("finds a time that overlaps the period", () => {
    expect(isBusyDuring([busy("10:30", "12:00")], period)).toBe(true);
    expect(isBusyDuring([busy("09:00", "12:00")], period)).toBe(true);
  });

  it("ignores times that only touch the period", () => {
    expect(
      isBusyDuring([busy("09:00", "10:00"), busy("11:00", "12:00")], period),
    ).toBe(false);
  });
});
