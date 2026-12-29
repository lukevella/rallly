import { nanoid } from "@rallly/utils/nanoid";
import { describe, expect, it } from "vitest";
import {
  buildCalendarEventInput,
  getNextRemovalAttemptAt,
  getProviderEventId,
} from "./utils";

describe("getProviderEventId", () => {
  it("uses only the characters and length Google allows", () => {
    expect(getProviderEventId(nanoid())).toMatch(/^[0-9a-v]{5,1024}$/);
  });
});

describe("getNextRemovalAttemptAt", () => {
  const now = new Date("2026-07-01T00:00:00Z");

  it("waits longer after each try, then gives up", () => {
    const first = getNextRemovalAttemptAt({ attempts: 1, now });
    const second = getNextRemovalAttemptAt({ attempts: 2, now });
    expect(first).toEqual(new Date("2026-07-01T00:01:00Z"));
    expect(second).toEqual(new Date("2026-07-01T00:05:00Z"));
    expect(getNextRemovalAttemptAt({ attempts: 8, now })).toBeNull();
  });
});

describe("buildCalendarEventInput", () => {
  const params: Parameters<typeof buildCalendarEventInput>[0] = {
    event: {
      id: "event-1",
      title: "Team offsite",
      description: "Bring a laptop",
      start: new Date("2026-07-01T09:00:00Z"),
      end: new Date("2026-07-01T10:00:00Z"),
      allDay: false,
      timeZone: "Europe/London",
      hideAttendees: true,
    },
    locationText: undefined,
    conferencingUri: undefined,
    pollUrl: undefined,
    guests: [],
    organizerEmail: "host@example.com",
    fallbackTimeZone: "Europe/Malta",
  };

  it("carries the location, the call link and the poll link", () => {
    expect(
      buildCalendarEventInput({
        ...params,
        locationText: "Room 4",
        conferencingUri: "https://meet.example.com/abc",
        pollUrl: "https://rallly.co/invite/p1",
      }),
    ).toMatchObject({
      location: "Room 4",
      description:
        "Bring a laptop\n\nhttps://meet.example.com/abc\n\nhttps://rallly.co/invite/p1",
    });
  });

  it("uses the call link as the location when there is no place", () => {
    expect(
      buildCalendarEventInput({
        ...params,
        conferencingUri: "https://meet.example.com/abc",
      }).location,
    ).toBe("https://meet.example.com/abc");
  });

  it("does not invite the account that owns the calendar", () => {
    expect(
      buildCalendarEventInput({
        ...params,
        guests: [
          { name: "Host", email: "Host@Example.com " },
          { name: "Ada", email: "ada@example.com" },
        ],
      }).guests,
    ).toEqual([{ name: "Ada", email: "ada@example.com" }]);
  });

  it("reads a floating time as the host's wall clock", () => {
    expect(
      buildCalendarEventInput({
        ...params,
        event: { ...params.event, timeZone: null },
      }),
    ).toMatchObject({
      // 09:00 in Malta, which is two hours ahead of UTC in July.
      start: new Date("2026-07-01T07:00:00Z"),
      end: new Date("2026-07-01T08:00:00Z"),
      timeZone: "Europe/Malta",
    });
  });

  it("keeps the dates of an all-day event", () => {
    expect(
      buildCalendarEventInput({
        ...params,
        event: {
          ...params.event,
          allDay: true,
          timeZone: null,
          start: new Date("2026-07-01T00:00:00Z"),
          end: new Date("2026-07-02T00:00:00Z"),
        },
      }),
    ).toMatchObject({
      start: new Date("2026-07-01T00:00:00Z"),
      end: new Date("2026-07-02T00:00:00Z"),
      timeZone: null,
    });
  });
});
