import { describe, expect, it } from "vitest";
import {
  getPostHogInitOptions,
  isInReplaySample,
  maskEmails,
  REPLAY_SAMPLE_PERCENT,
} from "./client-config";

describe("getPostHogInitOptions", () => {
  it("shares the anonymous id across subdomains", () => {
    const options = getPostHogInitOptions();

    expect(options.persistence).toBe("localStorage+cookie");
    expect(options.cross_subdomain_cookie).toBe(true);
    expect(options.cookieWinsOnConflict).toBe(true);
    expect(options.cookieless_mode).toBeUndefined();
  });

  it("never creates person profiles for anonymous ids", () => {
    expect(getPostHogInitOptions().person_profiles).toBe("identified_only");
  });

  it("leaves session recording off until a sampled user starts it", () => {
    expect(getPostHogInitOptions().disable_session_recording).toBe(true);
  });
});

describe("isInReplaySample", () => {
  it("gives the same answer for the same user every time", () => {
    const userId = "cm1a2b3c4d5e6f7g8h9i0j";
    expect(isInReplaySample(userId)).toBe(isInReplaySample(userId));
  });

  it("samples close to the configured share of users", () => {
    const total = 20_000;
    let sampled = 0;
    for (let i = 0; i < total; i++) {
      if (isInReplaySample(`user_${i}_${(i * 7919).toString(36)}`)) sampled++;
    }
    const percent = (sampled / total) * 100;
    expect(percent).toBeGreaterThan(REPLAY_SAMPLE_PERCENT - 1);
    expect(percent).toBeLessThan(REPLAY_SAMPLE_PERCENT + 1);
  });
});

describe("maskEmails", () => {
  it("masks email addresses and keeps the surrounding text", () => {
    expect(maskEmails("Invite sent to jessie@example.com")).toBe(
      `Invite sent to ${"*".repeat(18)}`,
    );
  });

  it("leaves text without an email untouched", () => {
    expect(maskEmails("Team standup")).toBe("Team standup");
  });
});
