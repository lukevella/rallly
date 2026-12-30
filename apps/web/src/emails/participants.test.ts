import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/billing/constants", () => ({ isBillingEnabled: true }));

import {
  SELF_MANAGED_PARTICIPANT_EMAILS,
  sendsParticipantEmail,
} from "./participants";

describe("sendsParticipantEmail", () => {
  it("sends when the poll has no space or the setting is off", () => {
    expect(sendsParticipantEmail("poll_invite", null)).toBe(true);
    expect(
      sendsParticipantEmail("poll_invite", {
        tier: "pro",
        selfManagedParticipantEmails: false,
      }),
    ).toBe(true);
  });

  it("sends none of the listed emails when the setting is on", () => {
    for (const { kind } of SELF_MANAGED_PARTICIPANT_EMAILS) {
      expect(
        sendsParticipantEmail(kind, {
          tier: "pro",
          selfManagedParticipantEmails: true,
        }),
      ).toBe(false);
    }
  });

  it("sends again once the space loses Pro, since webhooks stop too", () => {
    expect(
      sendsParticipantEmail("event_invite", {
        tier: "hobby",
        selfManagedParticipantEmails: true,
      }),
    ).toBe(true);
  });
});
