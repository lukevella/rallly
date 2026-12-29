import { describe, expect, it } from "vitest";
import {
  describeGoogleError,
  getCalendarErrorReasons,
  getGoogleRequestFailure,
  toBusyTimes,
  toGoogleEvent,
} from "./utils";

const response = (status: number, data?: unknown) =>
  Object.assign(new Error("Request failed"), { response: { status, data } });

const apiError = (status: number, reason: string) =>
  response(status, { error: { code: status, errors: [{ reason }] } });

describe("getGoogleRequestFailure", () => {
  it.each([
    ["the user removed access", response(400, { error: "invalid_grant" })],
    ["the token is rejected", response(401)],
    ["a permission is missing", apiError(403, "insufficientPermissions")],
  ])("is access_revoked when %s", (_, error) => {
    expect(getGoogleRequestFailure(error)).toBe("access_revoked");
  });

  it.each([
    ["Google never answers", new Error("socket hang up")],
    ["Google has an outage", response(503, "<html></html>")],
    ["the rate limit is reached", apiError(403, "rateLimitExceeded")],
    ["there are too many requests", response(429)],
  ])("is unreachable when %s", (_, error) => {
    expect(getGoogleRequestFailure(error)).toBe("unreachable");
  });

  it("is refused for any other answer", () => {
    expect(getGoogleRequestFailure(apiError(403, "forbidden"))).toBe("refused");
    expect(getGoogleRequestFailure(response(400))).toBe("refused");
  });
});

describe("describeGoogleError", () => {
  it("leaves out the request, which names the guests", () => {
    const error = Object.assign(apiError(403, "forbidden"), {
      config: { data: { attendees: [{ email: "ada@example.com" }] } },
    });
    const described = describeGoogleError(error);
    expect(described).toMatchObject({
      status: 403,
      providerReason: "forbidden",
    });
    expect(JSON.stringify(described)).not.toContain("ada@example.com");
    expect(described).not.toHaveProperty("err");
  });

  it("keeps an error that did not come from a request", () => {
    const error = new Error("Bad credential");
    expect(describeGoogleError(error)).toEqual({ err: error });
  });
});

describe("toBusyTimes", () => {
  it("lists the times of every calendar Google could read", () => {
    expect(
      toBusyTimes({
        calendars: {
          "ada@example.com": {
            busy: [
              { start: "2026-07-01T09:00:00Z", end: "2026-07-01T10:00:00Z" },
            ],
          },
          "gone@example.com": { errors: [{ reason: "notFound" }] },
        },
      }),
    ).toEqual([
      {
        start: new Date("2026-07-01T09:00:00Z"),
        end: new Date("2026-07-01T10:00:00Z"),
      },
    ]);
  });
});

describe("getCalendarErrorReasons", () => {
  it("says why calendars could not be read, without naming them", () => {
    expect(
      getCalendarErrorReasons({
        calendars: {
          "ada@example.com": { busy: [] },
          "gone@example.com": { errors: [{ reason: "notFound" }] },
          "broken@example.com": { errors: [{}] },
        },
      }),
    ).toEqual(["notFound", "unknown"]);
  });
});

describe("toGoogleEvent", () => {
  const event = {
    id: "abc",
    title: "Team offsite",
    description: undefined,
    location: undefined,
    start: new Date("2026-07-01T09:00:00Z"),
    end: new Date("2026-07-01T10:00:00Z"),
    allDay: false,
    timeZone: "Europe/Malta",
    guests: [{ name: "Ada", email: "ada@example.com" }],
    showGuestList: false,
  };

  it("hides the guests from each other unless the host shows them", () => {
    expect(toGoogleEvent(event).guestsCanSeeOtherGuests).toBe(false);
    expect(
      toGoogleEvent({ ...event, showGuestList: true }).guestsCanSeeOtherGuests,
    ).toBe(true);
  });

  it("does not reveal how a guest voted", () => {
    expect(toGoogleEvent(event).attendees).toEqual([
      { displayName: "Ada", email: "ada@example.com" },
    ]);
  });

  it("sends an all-day event as dates", () => {
    expect(
      toGoogleEvent({
        ...event,
        allDay: true,
        timeZone: null,
        start: new Date("2026-07-01T00:00:00Z"),
        end: new Date("2026-07-02T00:00:00Z"),
      }),
    ).toMatchObject({
      start: { date: "2026-07-01" },
      end: { date: "2026-07-02" },
    });
  });
});
