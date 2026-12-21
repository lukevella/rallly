import { describe, expect, it } from "vitest";
import {
  getPostHogInitOptions,
  INVITE_REPLAY_SAMPLE_PERCENT,
  isInInviteReplaySample,
  isInReplaySample,
  maskEmails,
  maskReplayAttribute,
  maskReplayText,
  REPLAY_SAMPLE_PERCENT,
  redactUrlCredentials,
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

  // Stands in for a text node's parent: answers closest() from the markers
  // on it and its ancestors, nearest first
  function elementUnder(...markers: ("mask" | "unmask")[]) {
    const nearest = markers.at(-1);
    return {
      closest: () =>
        nearest
          ? {
              hasAttribute: (name: string) => name === `data-replay-${nearest}`,
            }
          : null,
    } as unknown as Element;
  }

  it("masks every character inside a masked element on any path", () => {
    expect(maskReplayText("Jessie", "/polls", elementUnder("mask"))).toBe(
      "******",
    );
  });

  it("keeps opted-in text readable on the invite page", () => {
    expect(
      maskReplayText(
        "Mon 12 Jan",
        "/invite/abc123",
        elementUnder("mask", "unmask"),
      ),
    ).toBe("Mon 12 Jan");
  });

  it("masks a masked element nested inside an opted-in one", () => {
    expect(
      maskReplayText(
        "Jessie",
        "/invite/abc123",
        elementUnder("mask", "unmask", "mask"),
      ),
    ).toBe("******");
  });

  it("still masks email addresses in opted-in text", () => {
    expect(
      maskReplayText(
        "Sent to jessie@example.com",
        "/invite/abc123",
        elementUnder("unmask"),
      ),
    ).toBe(`Sent to ${"*".repeat(18)}`);
  });

  it("masks only email addresses elsewhere", () => {
    expect(maskReplayText("Signed in as jessie@example.com", "/polls")).toBe(
      `Signed in as ${"*".repeat(18)}`,
    );
  });
});

describe("maskReplayAttribute", () => {
  it("masks text attributes on the invite page", () => {
    expect(
      maskReplayAttribute(
        "aria-label",
        "Delete Jessie's comment",
        "/invite/abc123",
      ),
    ).toBe("****** ******** *******");
  });

  it("leaves attributes that do not carry text alone", () => {
    expect(maskReplayAttribute("class", "flex gap-2", "/invite/abc123")).toBe(
      "flex gap-2",
    );
  });
});

describe("redactUrlCredentials", () => {
  it("redacts invite tokens under either name", () => {
    expect(
      redactUrlCredentials(
        "https://app.rallly.co/invite/abc?token=s3cret&utm_source=email#top",
      ),
    ).toBe(
      "https://app.rallly.co/invite/abc?token=[redacted]&utm_source=email#top",
    );
    expect(redactUrlCredentials("/invite/abc?x=1&invite=s3cret")).toBe(
      "/invite/abc?x=1&invite=[redacted]",
    );
  });

  it("leaves URLs without a credential unchanged", () => {
    expect(redactUrlCredentials("https://app.rallly.co/invite/abc")).toBe(
      "https://app.rallly.co/invite/abc",
    );
  });
});
