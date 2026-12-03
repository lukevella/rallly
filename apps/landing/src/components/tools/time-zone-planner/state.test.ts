import { describe, expect, it } from "vitest";
import type { PlannerState } from "./state";
import {
  defaultState,
  isValidDate,
  isValidDuration,
  parseAmount,
  parseState,
  removeCity,
  STATE_PARAMS,
  serializeState,
  splitDuration,
  toDurationMinutes,
} from "./state";

const state: PlannerState = {
  ...defaultState,
  participants: [{ cityId: "dubai" }, { cityId: "london" }],
};

describe("parseState", () => {
  it("round trips through the URL", () => {
    expect(parseState(serializeState(state), defaultState)).toEqual(state);
  });

  it("keeps an explicit time format and drops an unknown one", () => {
    const withFormat = { ...state, timeFormat: "24h" as const };
    expect(parseState(serializeState(withFormat), defaultState)).toEqual(
      withFormat,
    );
    expect(parseState("?f=36h", defaultState).timeFormat).toBeUndefined();
    expect(serializeState(state)).not.toContain("f=");
    const written = new URLSearchParams(serializeState(withFormat));
    expect([...new Set(written.keys())].sort()).toEqual(
      [...STATE_PARAMS].sort(),
    );
  });

  it("ignores names from older links", () => {
    expect(
      parseState("?p=london.Maya&p=new-york", defaultState).participants,
    ).toEqual([{ cityId: "london" }, { cityId: "new-york" }]);
  });

  it("falls back per field on bad input", () => {
    expect(parseState("?p=unknown", defaultState).participants).toEqual(
      defaultState.participants,
    );
    expect(parseState("?t=99999&dur=60", defaultState).startMinute).toBe(1380);
    expect(parseState("?t=-5", defaultState).startMinute).toBe(0);
    expect(parseState("?t=1027", defaultState).startMinute).toBe(1020);
    expect(parseState("?t=abc", defaultState).startMinute).toBe(
      defaultState.startMinute,
    );
    expect(parseState("?d=not-a-date", defaultState).date).toBe(
      defaultState.date,
    );
    expect(parseState("?d=2026-02-30", defaultState).date).toBe(
      defaultState.date,
    );
    expect(parseState("?dur=7", defaultState).duration).toBe(60);
    expect(parseState("?dur=75", defaultState).duration).toBe(75);
    expect(parseState("?dur=1000", defaultState).duration).toBe(60);
    expect(parseState("?dur=0", defaultState).duration).toBe(60);
    expect(parseState("", defaultState)).toEqual(defaultState);
  });

  it("caps participants", () => {
    const many = Array.from({ length: 30 }, () => "p=london").join("&");
    expect(parseState(`?${many}`, defaultState).participants).toHaveLength(12);
  });
});

describe("removeCity", () => {
  it("keeps the last city", () => {
    const one: PlannerState = {
      ...state,
      participants: [{ cityId: "london" }],
    };
    expect(removeCity(one, 0, () => 0).participants).toHaveLength(1);
  });

  it("re-anchors the selection when the first city goes", () => {
    const next = removeCity({ ...state, startMinute: 1020 }, 0, () => -240);
    expect(next.participants).toEqual([{ cityId: "london" }]);
    expect(next.startMinute).toBe(780);
  });

  it("leaves the selection alone for other rows", () => {
    const next = removeCity({ ...state, startMinute: 1020 }, 1, () => -240);
    expect(next.participants).toEqual([{ cityId: "dubai" }]);
    expect(next.startMinute).toBe(1020);
  });

  it("clamps a shifted selection into the day", () => {
    expect(
      removeCity({ ...state, startMinute: 60 }, 0, () => -240).startMinute,
    ).toBe(0);
  });
});

describe("isValidDate", () => {
  it("accepts real dates in a sensible range", () => {
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("12345-12-03")).toBe(false);
    expect(isValidDate("0001-01-01")).toBe(false);
    expect(isValidDate("2101-01-01")).toBe(false);
  });
});

describe("isValidDuration", () => {
  it("accepts multiples of 5 from 5 minutes to 12 hours", () => {
    expect(isValidDuration(5)).toBe(true);
    expect(isValidDuration(75)).toBe(true);
    expect(isValidDuration(720)).toBe(true);
    expect(isValidDuration(7)).toBe(false);
    expect(isValidDuration(725)).toBe(false);
    expect(isValidDuration(Number.NaN)).toBe(false);
  });
});

describe("splitDuration", () => {
  it("uses hours for whole and quarter hours", () => {
    expect(splitDuration(120)).toEqual({ amount: 2, unit: "hours" });
    expect(splitDuration(90)).toEqual({ amount: 1.5, unit: "hours" });
    expect(splitDuration(75)).toEqual({ amount: 1.25, unit: "hours" });
  });

  it("uses minutes otherwise", () => {
    expect(splitDuration(45)).toEqual({ amount: 45, unit: "minutes" });
    expect(splitDuration(50)).toEqual({ amount: 50, unit: "minutes" });
    expect(splitDuration(95)).toEqual({ amount: 95, unit: "minutes" });
  });
});

describe("toDurationMinutes", () => {
  it("converts and rejects invalid amounts", () => {
    expect(toDurationMinutes(1.5, "hours")).toBe(90);
    expect(toDurationMinutes(50, "minutes")).toBe(50);
    expect(toDurationMinutes(13, "hours")).toBeNull();
    expect(toDurationMinutes(7, "minutes")).toBeNull();
    expect(toDurationMinutes(Number.NaN, "minutes")).toBeNull();
  });
});

describe("parseAmount", () => {
  it("accepts a dot or a comma as the decimal separator", () => {
    expect(parseAmount("1.5")).toBe(1.5);
    expect(parseAmount("1,5")).toBe(1.5);
    expect(parseAmount(" 45 ")).toBe(45);
    expect(parseAmount(",25")).toBe(0.25);
  });

  it("rejects anything that is not a plain positive number", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("1.2.3")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("1e3")).toBeNull();
  });
});
