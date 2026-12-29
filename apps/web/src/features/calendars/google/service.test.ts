import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GoogleCalendarService } from "./service";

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
  showGuestList: false,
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
