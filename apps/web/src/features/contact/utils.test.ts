import { describe, expect, it } from "vitest";
import { canUseContacts } from "./utils";

describe("canUseContacts", () => {
  it.each([
    { shared: false, memberCount: 1, expected: true },
    { shared: true, memberCount: 1, expected: true },
    { shared: true, memberCount: 4, expected: true },
    { shared: false, memberCount: 2, expected: false },
  ])("shared: $shared, members: $memberCount → $expected", ({
    shared,
    memberCount,
    expected,
  }) => {
    expect(canUseContacts({ shared, memberCount })).toBe(expected);
  });
});
