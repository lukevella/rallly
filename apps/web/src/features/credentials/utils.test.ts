import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAccessTokenFresh } from "./utils";

describe("isAccessTokenFresh", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-07-01T09:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["expires later", "2026-07-01T09:30:00Z", true],
    ["is about to expire", "2026-07-01T09:00:30Z", false],
    ["has expired", "2026-07-01T08:00:00Z", false],
  ])("when the token %s", (_, expiresAt, fresh) => {
    expect(
      isAccessTokenFresh({ secret: { expiresAt }, expiresAt: undefined }),
    ).toBe(fresh);
    expect(
      isAccessTokenFresh({ secret: {}, expiresAt: new Date(expiresAt) }),
    ).toBe(fresh);
  });

  it("is false when the expiry is unknown", () => {
    expect(isAccessTokenFresh({ secret: {}, expiresAt: undefined })).toBe(
      false,
    );
  });
});
