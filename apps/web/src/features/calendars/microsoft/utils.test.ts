import { describe, expect, it } from "vitest";
import { OAuth2RequestError } from "@/lib/oauth/errors";
import {
  describeMicrosoftError,
  getMicrosoftRequestFailure,
  isMissingMailboxError,
  MicrosoftGraphError,
  toBusyTimes,
  toGraphEvent,
} from "./utils";

const graphError = (status: number, code?: string) =>
  new MicrosoftGraphError({ status, code });

describe("getMicrosoftRequestFailure", () => {
  it.each([
    [new OAuth2RequestError("invalid_grant"), "access_revoked"],
    [new OAuth2RequestError("consent_required"), "access_revoked"],
    [graphError(401), "access_revoked"],
    [graphError(429), "unreachable"],
    [graphError(503), "unreachable"],
    [new TypeError("fetch failed"), "unreachable"],
    [graphError(400), "refused"],
    [new OAuth2RequestError("invalid_client"), "refused"],
  ])("reads %s as %s", (error, reason) => {
    expect(getMicrosoftRequestFailure(error)).toBe(reason);
  });
});

it("logs no description, which can name the account", () => {
  const error = new OAuth2RequestError("invalid_grant", "jessie@example.com");
  expect(JSON.stringify(describeMicrosoftError(error))).not.toContain("jessie");
});

it("knows an account without a mailbox", () => {
  expect(
    isMissingMailboxError(graphError(404, "MailboxNotEnabledForRESTAPI")),
  ).toBe(true);
  expect(isMissingMailboxError(graphError(404, "ErrorItemNotFound"))).toBe(
    false,
  );
});

describe("toBusyTimes", () => {
  const event = {
    start: { dateTime: "2026-07-01T09:00:00.0000000" },
    end: { dateTime: "2026-07-01T10:00:00.0000000" },
    showAs: "busy",
  };
  const july1 = {
    start: new Date("2026-07-01T04:00:00Z"),
    end: new Date("2026-07-02T04:00:00Z"),
  };
  const read = (events: Parameters<typeof toBusyTimes>[0]["events"]) =>
    toBusyTimes({ events, ...july1, timeZone: "America/New_York" });

  it("reads the times as UTC", () => {
    expect(read([event])).toEqual([
      {
        start: new Date("2026-07-01T09:00:00Z"),
        end: new Date("2026-07-01T10:00:00Z"),
      },
    ]);
  });

  it("counts tentative and out of office, but not free time", () => {
    const withStatus = (showAs: string) => read([{ ...event, showAs }]).length;
    expect(["busy", "tentative", "oof"].map(withStatus)).toEqual([1, 1, 1]);
    expect(["free", "workingElsewhere"].map(withStatus)).toEqual([0, 0]);
    expect(read([{ ...event, isCancelled: true }])).toEqual([]);
  });

  it("makes an all-day event last the user's day", () => {
    const allDay = (from: string, to: string) => ({
      ...event,
      isAllDay: true,
      start: { dateTime: `${from}T00:00:00.0000000` },
      end: { dateTime: `${to}T00:00:00.0000000` },
    });
    expect(read([allDay("2026-07-01", "2026-07-02")])).toEqual([july1]);
    // In UTC it would reach into the period.
    expect(read([allDay("2026-07-02", "2026-07-03")])).toEqual([]);
  });

  it("leaves out events outside the period or without a length", () => {
    expect(
      read([
        { ...event, start: event.end },
        {
          ...event,
          start: { dateTime: "2026-06-30T09:00:00" },
          end: { dateTime: "2026-06-30T10:00:00" },
        },
      ]),
    ).toEqual([]);
  });
});

it("gives an all-day event midnights in one time zone, as Microsoft requires", () => {
  expect(
    toGraphEvent({
      id: "abc123",
      title: "Offsite",
      description: undefined,
      location: undefined,
      start: new Date("2026-07-01T00:00:00Z"),
      end: new Date("2026-07-03T00:00:00Z"),
      allDay: true,
      timeZone: null,
      guests: [],
      showGuestList: true,
    }),
  ).toMatchObject({
    isAllDay: true,
    start: { dateTime: "2026-07-01T00:00:00", timeZone: "UTC" },
    end: { dateTime: "2026-07-03T00:00:00", timeZone: "UTC" },
    hideAttendees: false,
  });
});
