import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GoogleCalendarService } from "./service";
import { getGoogleRequestFailure } from "./utils";

vi.mock("@/env", () => ({
  env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const event = {
  id: "abc",
  title: "Team offsite",
  description: undefined,
  location: undefined,
  start: new Date("2026-07-01T09:00:00Z"),
  end: new Date("2026-07-01T10:00:00Z"),
  allDay: false,
  timeZone: "Europe/London",
  guests: [],
};

// Google's client keeps the first fetch it finds, so every test shares one.
const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** Google has the id already, and answers the lookup with this event. */
function createWhenTaken(existing: unknown) {
  fetchMock.mockImplementation(async (_url, init) =>
    init?.method === "POST"
      ? json(409, { error: { code: 409, errors: [{ reason: "duplicate" }] } })
      : json(200, existing),
  );
  return new GoogleCalendarService({
    credentials: { accessToken: "token" },
  }).createEvent({ calendarId: "primary", event });
}

describe("createEvent when an earlier attempt took the id", () => {
  it("returns the event that attempt created", async () => {
    await expect(
      createWhenTaken({ status: "confirmed", htmlLink: "https://example.com" }),
    ).resolves.toEqual({ url: "https://example.com" });
  });

  it("fails when the event was deleted since", async () => {
    await expect(
      createWhenTaken({ status: "cancelled", htmlLink: "https://example.com" }),
    ).rejects.toMatchObject({ response: { status: 409 } });
  });
});

describe("listBusyTimes", () => {
  it("keeps the times of one request when another fails", async () => {
    // More calendars than one request can ask for.
    const calendarIds = Array.from({ length: 51 }, (_, i) => `calendar-${i}`);
    fetchMock.mockImplementation(async (_url, init) =>
      String(init?.body).includes('"calendar-0"')
        ? json(200, {
            calendars: {
              "calendar-0": {
                busy: [
                  {
                    start: "2026-07-01T09:00:00Z",
                    end: "2026-07-01T10:00:00Z",
                  },
                ],
              },
              "calendar-1": { errors: [{ reason: "notFound" }] },
            },
          })
        : json(503, {}),
    );
    await expect(
      new GoogleCalendarService({
        credentials: { accessToken: "token" },
      }).listBusyTimes({ calendarIds, start: event.start, end: event.end }),
    ).resolves.toEqual({
      busyTimes: [{ start: event.start, end: event.end }],
      requestErrors: [
        expect.objectContaining({
          response: expect.objectContaining({ status: 503 }),
        }),
      ],
      calendarErrorReasons: ["notFound"],
    });
  });
});

describe("refreshAccessToken", () => {
  it("returns the new token and when it expires", async () => {
    fetchMock.mockImplementation(async () =>
      json(200, { access_token: "new", expires_in: 3600 }),
    );
    const before = Date.now();
    const tokens = await GoogleCalendarService.refreshAccessToken("refresh");
    expect(tokens.accessToken).toBe("new");
    expect(tokens.expiresAt?.getTime()).toBeGreaterThanOrEqual(
      before + 3600 * 1000,
    );
  });

  it("fails as a revoked grant when the user removed access", async () => {
    fetchMock.mockImplementation(async () =>
      json(400, { error: "invalid_grant" }),
    );
    const error = await GoogleCalendarService.refreshAccessToken(
      "refresh",
    ).catch((cause: unknown) => cause);
    expect(getGoogleRequestFailure(error)).toBe("access_revoked");
  });
});
