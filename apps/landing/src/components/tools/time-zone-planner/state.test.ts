import { describe, expect, it } from "vitest";
import type { PlannerState } from "./state";
import { defaultState, parseState, removeCity, serializeState } from "./state";

const state: PlannerState = {
  ...defaultState,
  participants: [{ cityId: "dubai", name: "You" }, { cityId: "london" }],
};

describe("parseState", () => {
  it("round trips through the URL", () => {
    expect(parseState(serializeState(state), defaultState)).toEqual(state);
  });

  it("keeps names with spaces and dots", () => {
    const named: PlannerState = {
      ...defaultState,
      participants: [{ cityId: "new-york", name: "Tom J. Smith" }],
    };
    expect(parseState(serializeState(named), defaultState)).toEqual(named);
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
    expect(parseState("", defaultState)).toEqual(defaultState);
  });

  it("caps names and participants", () => {
    const long = "x".repeat(100);
    expect(
      parseState(`?p=london.${long}`, defaultState).participants[0]?.name,
    ).toHaveLength(40);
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
    expect(next.participants).toEqual([{ cityId: "dubai", name: "You" }]);
    expect(next.startMinute).toBe(1020);
  });

  it("clamps a shifted selection into the day", () => {
    expect(
      removeCity({ ...state, startMinute: 60 }, 0, () => -240).startMinute,
    ).toBe(0);
  });
});
