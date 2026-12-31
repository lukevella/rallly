import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOutlookCalendar, OutlookMailbox } from "./service";

const fetchMock =
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const service = createOutlookCalendar({ accessToken: "token" });

const event = {
  start: { dateTime: "2026-07-01T09:00:00.0000000" },
  end: { dateTime: "2026-07-01T10:00:00.0000000" },
  showAs: "busy",
};
const listBusyTimes = (calendarIds: string[]) =>
  Effect.runPromise(
    service.listBusyTimes({
      calendarIds,
      start: new Date("2026-07-01T00:00:00Z"),
      end: new Date("2026-07-02T00:00:00Z"),
      timeZone: "UTC",
    }),
  );

it("lists every page of calendars and selects the main one", async () => {
  fetchMock.mockImplementation(async (url) =>
    url === "https://next.example.com"
      ? Response.json({ value: [{ id: "b", name: "Family", hexColor: "" }] })
      : Response.json({
          value: [{ id: "a", name: "Calendar", isDefaultCalendar: true }],
          "@odata.nextLink": "https://next.example.com",
        }),
  );
  expect(await Effect.runPromise(service.listCalendars())).toMatchObject([
    { id: "a", name: "Calendar", isPrimary: true, isSelected: true },
    { id: "b", name: "Family", isPrimary: false, isSelected: false },
  ]);
  expect(fetchMock.mock.calls[0]?.[1].headers).toEqual({
    Authorization: "Bearer token",
  });
});

it("lets events be created only in the user's own calendars", async () => {
  const calendar = (id: string, address: string, canEdit = true) => ({
    id,
    canEdit,
    isDefaultCalendar: id === "main",
    owner: { address },
  });
  fetchMock.mockImplementation(async () =>
    Response.json({
      value: [
        calendar("shared", "colleague@example.com"),
        calendar("main", "Host@example.com"),
        calendar("own", "host@example.com"),
        calendar("holidays", "host@example.com", false),
      ],
    }),
  );
  const calendars = await Effect.runPromise(service.listCalendars());
  expect(
    calendars.filter(({ isWritable }) => isWritable).map(({ id }) => id),
  ).toEqual(["main", "own"]);
  // Whose calendar is shared with the user is not Rallly's to keep.
  expect(JSON.stringify(calendars)).not.toContain("colleague");
});

const newEvent = {
  id: "abc123",
  title: "Team offsite",
  description: undefined,
  location: "Room 1",
  start: new Date("2026-07-01T09:00:00Z"),
  end: new Date("2026-07-01T10:00:00Z"),
  allDay: false,
  timeZone: "Europe/Madrid",
  guests: [{ name: "Jessie Smith", email: "jessie@example.com" }],
  showGuestList: false,
};

/** An Outlook calendar that answers searches, creates and removals. */
function mockCalendar({
  found = [],
  onCreate = () =>
    Response.json({ id: "new", webLink: "https://outlook.example.com/new" }),
  onDelete = () => new Response(null, { status: 204 }),
}: {
  /** What each search finds in turn. The last one repeats. */
  found?: object[][];
  onCreate?: () => Response;
  onDelete?: () => Response;
}) {
  let searches = 0;
  fetchMock.mockImplementation(async (_url, { method }) => {
    if (method === "POST") {
      return onCreate();
    }
    if (method === "DELETE") {
      return onDelete();
    }
    const value = found[Math.min(searches, found.length - 1)] ?? [];
    searches += 1;
    return Response.json({ value });
  });
}

const requests = (method: string) =>
  fetchMock.mock.calls.filter(([, init]) => init.method === method);

describe("createEvent", () => {
  const create = () =>
    Effect.runPromise(
      service.createEvent({ calendarId: "a/b", event: newEvent }),
    );
  const existing = { id: "x", webLink: "https://outlook.example.com/x" };

  it("creates the event with its guests and Rallly's id", async () => {
    mockCalendar({});
    expect(await create()).toEqual({ url: "https://outlook.example.com/new" });

    const [[url, init] = ["", {}]] = requests("POST");
    expect(url).toContain("/calendars/a%2Fb/events");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      subject: "Team offsite",
      start: { dateTime: "2026-07-01T09:00:00", timeZone: "UTC" },
      end: { dateTime: "2026-07-01T10:00:00", timeZone: "UTC" },
      attendees: [
        {
          emailAddress: { name: "Jessie Smith", address: "jessie@example.com" },
        },
      ],
      hideAttendees: true,
      transactionId: "abc123",
    });
    // The search has to ask for the very property the event is saved with.
    const [property] = body.singleValueExtendedProperties;
    const search = decodeURIComponent(String(fetchMock.mock.calls[0]?.[0]));
    expect(search).toContain(`ep/id eq '${property.id}'`);
    expect(search).toContain(`ep/value eq '${property.value}'`);
  });

  it("returns the event an earlier attempt created", async () => {
    mockCalendar({ found: [[existing]] });
    expect(await create()).toEqual({ url: existing.webLink });
    expect(requests("POST")).toHaveLength(0);
  });

  it("returns the event when Microsoft refuses the repeat of a create", async () => {
    mockCalendar({
      found: [[], [existing]],
      onCreate: () => new Response(null, { status: 409 }),
    });
    expect(await create()).toEqual({ url: existing.webLink });
  });

  it.each([
    [403, "refused"],
    [503, "unreachable"],
  ])("fails on a %i that created nothing", async (status, reason) => {
    mockCalendar({ onCreate: () => new Response(null, { status }) });
    await expect(create()).rejects.toMatchObject({ reason });
  });
});

describe("removeEvent", () => {
  const remove = () =>
    Effect.runPromise(
      service.removeEvent({
        calendarId: "main",
        eventId: "abc123",
        notifyGuests: true,
      }),
    );

  it("removes the event it finds", async () => {
    mockCalendar({ found: [[{ id: "x/y" }]] });
    await remove();
    expect(requests("DELETE").map(([url]) => url)).toEqual([
      "https://graph.microsoft.com/v1.0/me/calendars/main/events/x%2Fy",
    ]);
  });

  it("counts an event that is gone as removed", async () => {
    mockCalendar({});
    await remove();
    expect(requests("DELETE")).toHaveLength(0);

    mockCalendar({
      found: [[{ id: "x" }]],
      onDelete: () => new Response(null, { status: 404 }),
    });
    await remove();
    expect(requests("DELETE")).toHaveLength(1);
  });

  it("fails when Microsoft can't be reached", async () => {
    mockCalendar({
      found: [[{ id: "x" }]],
      onDelete: () => new Response(null, { status: 503 }),
    });
    await expect(remove()).rejects.toMatchObject({ reason: "unreachable" });
  });
});

it("keeps the times it could read, and tells a lost calendar from a failure", async () => {
  fetchMock.mockImplementation(async (url) => {
    if (url.includes("/gone/")) {
      return Response.json(
        { error: { code: "ErrorItemNotFound" } },
        { status: 404 },
      );
    }
    return url.includes("/down/")
      ? new Response("", { status: 503 })
      : Response.json({ value: [event] });
  });
  expect(await listBusyTimes(["a/b", "gone", "down"])).toEqual({
    busyTimes: [
      {
        calendarId: "a/b",
        start: new Date("2026-07-01T09:00:00Z"),
        end: new Date("2026-07-01T10:00:00Z"),
      },
    ],
    requestErrors: [
      expect.objectContaining({
        reason: "unreachable",
        details: expect.objectContaining({ status: 503 }),
      }),
    ],
    calendarErrorReasons: ["ErrorItemNotFound"],
  });
  expect(fetchMock.mock.calls[0]?.[0]).toContain(
    "/calendars/a%2Fb/calendarView",
  );
});

it("never sends more than four requests at once", async () => {
  let open = 0;
  let mostOpen = 0;
  fetchMock.mockImplementation(async () => {
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    await new Promise((resolve) => setTimeout(resolve, 1));
    open -= 1;
    return Response.json({ value: [] });
  });
  await listBusyTimes(Array.from({ length: 9 }, (_, i) => `calendar-${i}`));
  expect(fetchMock).toHaveBeenCalledTimes(9);
  expect(mostOpen).toBe(4);
});

it("gives all pages together ten seconds, and stops the open request", async () => {
  vi.useFakeTimers();
  try {
    const signals: (AbortSignal | null | undefined)[] = [];
    fetchMock.mockImplementation(async (_url, { signal }) => {
      signals.push(signal);
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      return Response.json({
        value: [event],
        "@odata.nextLink": "https://next.example.com",
      });
    });
    const result = listBusyTimes(["a"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toMatchObject({
      busyTimes: [],
      requestErrors: [{ reason: "unreachable" }],
    });
    expect(signals.map((signal) => signal?.aborted)).toEqual([false, true]);
  } finally {
    vi.useRealTimers();
  }
});

it("reports every calendar it is asked for events of, so busy times stand in", async () => {
  const listBusyEvents = (calendarIds: string[]) =>
    Effect.runPromise(
      service.listBusyEvents({
        calendarIds,
        start: new Date("2026-07-01T00:00:00Z"),
        end: new Date("2026-07-02T00:00:00Z"),
      }),
    );

  expect(await listBusyEvents([])).toEqual({ events: [], failures: [] });
  expect(await listBusyEvents(["a"])).toMatchObject({
    events: [],
    failures: [{ calendarId: "a" }],
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([
  ["has a mailbox", () => Response.json({ value: [] }), "ok"],
  [
    "has no mailbox",
    () =>
      Response.json(
        { error: { code: "MailboxNotEnabledForRESTAPI" } },
        { status: 404 },
      ),
    "MissingMailboxError",
  ],
  [
    "can't be checked",
    () => new Response(null, { status: 503 }),
    "MailboxCheckError",
  ],
])("tells that an account %s", async (_, respond, expected) => {
  fetchMock.mockImplementation(async () => respond());

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const mailbox = yield* OutlookMailbox;
      yield* mailbox.check({ accessToken: "token" });
      return "ok";
    }).pipe(
      Effect.catch((error) => Effect.succeed(error._tag)),
      Effect.provide(OutlookMailbox.layer),
    ),
  );

  expect(result).toBe(expected);
});
