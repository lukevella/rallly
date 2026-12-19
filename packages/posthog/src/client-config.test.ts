import { describe, expect, it } from "vitest";
import {
  getPostHogInitOptions,
  INVITE_REPLAY_SAMPLE_PERCENT,
  isInInviteReplaySample,
  isInReplaySample,
  maskEmails,
  maskReplayText,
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

describe("isInInviteReplaySample", () => {
  it("gives the same answer for the same session every time", () => {
    const sessionId = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    expect(isInInviteReplaySample(sessionId)).toBe(
      isInInviteReplaySample(sessionId),
    );
  });

  it("samples close to the configured share of sessions", () => {
    const total = 200_000;
    let sampled = 0;
    for (let i = 0; i < total; i++) {
      if (isInInviteReplaySample(`0193a1b2-${i.toString(16)}-7e5f`)) sampled++;
    }
    const percent = (sampled / total) * 100;
    expect(percent).toBeGreaterThan(INVITE_REPLAY_SAMPLE_PERCENT * 0.8);
    expect(percent).toBeLessThan(INVITE_REPLAY_SAMPLE_PERCENT * 1.2);
  });
});

describe("maskReplayText", () => {
  it("masks every character on the invite page and keeps the spacing", () => {
    expect(maskReplayText("Voting as Jessie", "/invite/abc123")).toBe(
      "****** ** ******",
    );
  });

  it("masks every character inside a marked element on any path", () => {
    const element = {
      closest: (selector: string) =>
        selector === "[data-replay-mask]" ? {} : null,
    } as unknown as Element;
    expect(maskReplayText("Jessie", "/polls", element)).toBe("******");
  });

  it("masks only email addresses elsewhere", () => {
    expect(maskReplayText("Signed in as jessie@example.com", "/polls")).toBe(
      `Signed in as ${"*".repeat(18)}`,
    );
  });
});
