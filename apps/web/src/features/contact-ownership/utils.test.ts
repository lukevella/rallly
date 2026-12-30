import { describe, expect, it } from "vitest";
import { numberGroupName } from "./utils";

describe("numberGroupName", () => {
  it.each([
    { name: "Family", taken: [], expected: "Family" },
    { name: "Family", taken: ["family"], expected: "Family (2)" },
    {
      name: "Family",
      taken: ["Family", "FAMILY (2)"],
      expected: "Family (3)",
    },
  ])("$name among $taken → $expected", ({ name, taken, expected }) => {
    expect(numberGroupName(name, taken)).toBe(expected);
  });
});
