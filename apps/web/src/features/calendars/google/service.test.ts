import { auth } from "@googleapis/oauth2";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createGoogleCalendar } from "./service";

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

function createAuth() {
  const client = new auth.OAuth2();
  client.setCredentials({ access_token: "token" });
  return client;
}

/** Google has the id already, and answers the lookup with this event. */
function createWhenTaken(existing: unknown) {
  fetchMock.mockImplementation(async (_url, init) =>
    init?.method === "POST"
      ? json(409, { error: { code: 409, errors: [{ reason: "duplicate" }] } })
      : json(200, existing),
  );
  return Effect.runPromise(
    createGoogleCalendar({ auth: createAuth() }).createEvent({
      calendarId: "primary",
      event,
    }),
  );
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
    ).rejects.toMatchObject({
      reason: "refused",
      cause: { response: { status: 409 } },
    });
  });
});

describe("removeEvent", () => {
  const removeWhen = (status: number) => {
    fetchMock.mockImplementation(async () => json(status, {}));
    return Effect.runPromise(
      createGoogleCalendar({ auth: createAuth() }).removeEvent({
        calendarId: "primary",
        eventId: event.id,
        notifyGuests: true,
      }),
    );
  };

  it.each([
    404, 410,
  ])("counts an event that is gone (%i) as removed", (status) =>
    expect(removeWhen(status)).resolves.toBeUndefined());

  it("fails when Google refuses", () =>
    expect(removeWhen(403)).rejects.toMatchObject({ reason: "refused" }));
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
      Effect.runPromise(
        createGoogleCalendar({ auth: createAuth() }).listBusyTimes({
          calendarIds,
          start: event.start,
          end: event.end,
          timeZone: "UTC",
        }),
      ),
    ).resolves.toEqual({
      busyTimes: [
        { calendarId: "calendar-0", start: event.start, end: event.end },
      ],
      requestErrors: [
        expect.objectContaining({
          reason: "unreachable",
          details: expect.objectContaining({ status: 503 }),
        }),
      ],
      calendarErrorReasons: ["notFound"],
    });
  });
});

describe("listBusyEvents", () => {
  const item = (summary: string) => ({
    summary,
    start: { dateTime: "2026-07-01T09:00:00Z" },
    end: { dateTime: "2026-07-01T10:00:00Z" },
  });

  it("reads every page, and names the calendars that fail", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.includes("/broken/")) {
        return json(404, {});
      }
      return url.searchParams.get("pageToken")
        ? json(200, { items: [item("Second")] })
        : json(200, { items: [item("First")], nextPageToken: "next" });
    });
    await expect(
      Effect.runPromise(
        createGoogleCalendar({ auth: createAuth() }).listBusyEvents({
          calendarIds: ["work", "broken"],
          start: event.start,
          end: event.end,
        }),
      ),
    ).resolves.toEqual({
      events: ["First", "Second"].map((title) => ({
        calendarId: "work",
        title,
        start: event.start,
        end: event.end,
        dates: null,
      })),
      failures: [{ calendarId: "broken", error: expect.anything() }],
    });
  });

  // The last day of a week in Kiritimati (UTC+14) ends before the same date
  // starts in Pago Pago (UTC-11).
  it("finds an all-day event of a calendar in a distant time zone", async () => {
    const start = new Date("2026-06-28T10:00:00Z");
    const end = new Date("2026-07-05T10:00:00Z");
    const items = [
      {
        summary: "Holiday",
        start: { date: "2026-07-05" },
        end: { date: "2026-07-06" },
      },
      {
        summary: "After the week",
        start: { dateTime: "2026-07-05T12:00:00Z" },
        end: { dateTime: "2026-07-05T13:00:00Z" },
      },
    ];
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const timeMax = new Date(url.searchParams.get("timeMax") ?? "");
      const includesHoliday = timeMax > new Date("2026-07-05T11:00:00Z");
      return json(200, {
        timeZone: "Pacific/Pago_Pago",
        items: includesHoliday ? items : [],
      });
    });
    const { events } = await Effect.runPromise(
      createGoogleCalendar({ auth: createAuth() }).listBusyEvents({
        calendarIds: ["work"],
        start,
        end,
      }),
    );
    expect(events.map(({ title }) => title)).toEqual(["Holiday"]);
  });
});
