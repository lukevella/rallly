import { describe, expect, it } from "vitest";
import {
  formatEventDateTime,
  getEventListStatus,
  getEventPhase,
  getRegistrationRefusal,
  pastScheduledEventWhere,
  toPollEvents,
  upcomingScheduledEventWhere,
} from "./utils";

// 26 Jun 2026, 13:00–14:00 UTC.
const start = new Date(Date.UTC(2026, 5, 26, 13));
const end = new Date(Date.UTC(2026, 5, 26, 14));

describe("formatEventDateTime", () => {
  it("formats all-day events in UTC with no time", () => {
    const result = formatEventDateTime({
      start: new Date(Date.UTC(2026, 5, 26)),
      end: new Date(Date.UTC(2026, 5, 27)),
      allDay: true,
      timeZone: null,
      inviteeTimeZone: "America/New_York",
    });
    expect(result).toEqual({
      date: "June 26, 2026",
      time: undefined,
    });
  });

  it("renders fixed events in the invitee's zone with a zone name", () => {
    const result = formatEventDateTime({
      start,
      end,
      allDay: false,
      timeZone: "Europe/London",
      inviteeTimeZone: "America/New_York",
    });
    expect(result.date).toBe("June 26, 2026");
    expect(result.time).toContain("9:00");
    expect(result.time).toMatch(/10:00\sAM/);
    expect(result.time).toContain("EDT");
  });

  it("falls back to the event zone when the invitee zone is unknown", () => {
    const result = formatEventDateTime({
      start,
      end,
      allDay: false,
      timeZone: "Europe/London",
    });
    expect(result.time).toContain("2:00");
    expect(result.time).toMatch(/3:00\sPM/);
  });

  it("renders floating events as UTC wall time with no zone name", () => {
    const result = formatEventDateTime({
      start,
      end,
      allDay: false,
      timeZone: null,
      inviteeTimeZone: "America/New_York",
    });
    expect(result.time).toContain("1:00");
    expect(result.time).toMatch(/2:00\sPM/);
    expect(result.time).not.toMatch(/GMT|UTC|[A-Z]{3,4}$/);
  });

  it("respects the recipient's preferred time format", () => {
    const result = formatEventDateTime({
      start,
      end,
      allDay: false,
      timeZone: "Europe/London",
      timeFormat: "hours24",
    });
    expect(result.time).toContain("14:00");
    expect(result.time).not.toMatch(/PM/i);
  });

  it("formats in the recipient's locale", () => {
    const result = formatEventDateTime({
      start,
      end,
      allDay: false,
      timeZone: "Europe/Berlin",
      locale: "de",
    });
    expect(result.date).toBe("26. Juni 2026");
    expect(result.time).toContain("15:00");
  });
});

type TestEvent = {
  status: string;
  deletedAt: Date | null;
  allDay: boolean;
  start: Date;
  end: Date;
};

type Where =
  | ReturnType<typeof upcomingScheduledEventWhere>
  | ReturnType<typeof pastScheduledEventWhere>;

// Interprets the Prisma where clause against an in-memory event so the tests
// exercise the exact predicate the queries send to the database.
function matchesWhere(where: Where, event: TestEvent) {
  if (event.status !== where.status || event.deletedAt !== where.deletedAt) {
    return false;
  }
  return where.OR.some((arm) => {
    if (arm.allDay !== event.allDay) {
      return false;
    }
    if ("gt" in arm.end && arm.end.gt !== undefined) {
      return event.end.getTime() > arm.end.gt.getTime();
    }
    if ("lte" in arm.end && arm.end.lte !== undefined) {
      return event.end.getTime() <= arm.end.lte.getTime();
    }
    throw new Error("Unexpected end filter shape");
  });
}

function allDayEvent({ start, end }: { start: string; end: string }) {
  return {
    status: "confirmed",
    deletedAt: null,
    allDay: true,
    start: new Date(`${start}T00:00:00Z`),
    end: new Date(`${end}T00:00:00Z`),
  } satisfies TestEvent;
}

function timedEvent({ start, end }: { start: string; end: string }) {
  return {
    status: "confirmed",
    deletedAt: null,
    allDay: false,
    start: new Date(start),
    end: new Date(end),
  } satisfies TestEvent;
}

// 3pm July 1 in Honolulu (UTC-10)
const honolulu = {
  now: new Date("2025-07-02T01:00:00Z"),
  timeZone: "Pacific/Honolulu",
};

describe("upcomingScheduledEventWhere", () => {
  it("keeps today's all-day event upcoming for a viewer west of UTC", () => {
    // Stored as UTC midnight; end is exclusive (start + 1 day)
    const event = allDayEvent({ start: "2025-07-01", end: "2025-07-02" });

    expect(matchesWhere(upcomingScheduledEventWhere(honolulu), event)).toBe(
      true,
    );
    expect(matchesWhere(pastScheduledEventWhere(honolulu), event)).toBe(false);
  });

  it("moves the same all-day event to past for a viewer already on the next day", () => {
    const event = allDayEvent({ start: "2025-07-01", end: "2025-07-02" });
    const utcViewer = { now: honolulu.now, timeZone: "UTC" };

    expect(matchesWhere(upcomingScheduledEventWhere(utcViewer), event)).toBe(
      false,
    );
    expect(matchesWhere(pastScheduledEventWhere(utcViewer), event)).toBe(true);
  });

  it("keeps a multi-day all-day span upcoming through its final day", () => {
    const event = allDayEvent({ start: "2025-06-29", end: "2025-07-02" });

    expect(matchesWhere(upcomingScheduledEventWhere(honolulu), event)).toBe(
      true,
    );
  });

  it("counts an in-progress timed event as upcoming", () => {
    const event = timedEvent({
      start: "2025-07-02T00:30:00Z",
      end: "2025-07-02T01:30:00Z",
    });

    expect(matchesWhere(upcomingScheduledEventWhere(honolulu), event)).toBe(
      true,
    );
  });
});

describe("pastScheduledEventWhere", () => {
  it("is the exact negation of upcoming for the same inputs", () => {
    const events = [
      allDayEvent({ start: "2025-06-30", end: "2025-07-01" }),
      allDayEvent({ start: "2025-07-01", end: "2025-07-02" }),
      allDayEvent({ start: "2025-07-02", end: "2025-07-03" }),
      allDayEvent({ start: "2025-06-29", end: "2025-07-02" }),
      // Boundary: all-day event ending exactly at today's UTC midnight
      allDayEvent({ start: "2025-06-28", end: "2025-07-01" }),
      timedEvent({
        start: "2025-07-01T22:00:00Z",
        end: "2025-07-02T00:00:00Z",
      }),
      timedEvent({
        start: "2025-07-02T00:30:00Z",
        end: "2025-07-02T01:30:00Z",
      }),
      timedEvent({
        start: "2025-07-02T02:00:00Z",
        end: "2025-07-02T03:00:00Z",
      }),
      // Boundary: timed event ending exactly at now
      timedEvent({
        start: "2025-07-02T00:00:00Z",
        end: "2025-07-02T01:00:00Z",
      }),
    ];

    for (const viewer of [
      honolulu,
      { now: honolulu.now, timeZone: "UTC" },
      { now: honolulu.now, timeZone: "Asia/Tokyo" },
    ]) {
      const upcoming = upcomingScheduledEventWhere(viewer);
      const past = pastScheduledEventWhere(viewer);
      for (const event of events) {
        expect(matchesWhere(upcoming, event)).toBe(!matchesWhere(past, event));
      }
    }
  });
});

describe("getEventListStatus", () => {
  const now = new Date(Date.UTC(2026, 5, 26, 13, 30));

  it("keeps an in-progress timed event upcoming", () => {
    expect(
      getEventListStatus({
        status: "confirmed",
        allDay: false,
        end,
        now,
        timeZone: "UTC",
      }),
    ).toBe("upcoming");
  });

  it("marks a finished timed event past", () => {
    expect(
      getEventListStatus({
        status: "confirmed",
        allDay: false,
        end,
        now: new Date(Date.UTC(2026, 5, 26, 15)),
        timeZone: "UTC",
      }),
    ).toBe("past");
  });

  it("keeps an all-day event upcoming through its day in the viewer's zone", () => {
    // 26 Jun all-day; exclusive end is 27 Jun UTC midnight. At 23:30 on the
    // 26th in Los Angeles it is already the 27th in UTC.
    expect(
      getEventListStatus({
        status: "confirmed",
        allDay: true,
        end: new Date(Date.UTC(2026, 5, 27)),
        now: new Date(Date.UTC(2026, 5, 27, 6, 30)),
        timeZone: "America/Los_Angeles",
      }),
    ).toBe("upcoming");
  });

  it("marks a timed event past the moment it ends", () => {
    expect(
      getEventListStatus({
        status: "confirmed",
        allDay: false,
        end,
        now: end,
        timeZone: "UTC",
      }),
    ).toBe("past");
  });

  it("marks an all-day event past once its exclusive end is today", () => {
    // 26 Jun all-day; on 27 Jun in Los Angeles the exclusive end has arrived.
    expect(
      getEventListStatus({
        status: "confirmed",
        allDay: true,
        end: new Date(Date.UTC(2026, 5, 27)),
        now: new Date(Date.UTC(2026, 5, 27, 8)),
        timeZone: "America/Los_Angeles",
      }),
    ).toBe("past");
  });

  it("passes canceled and unconfirmed through", () => {
    const args = { allDay: false, end, now, timeZone: "UTC" };
    expect(getEventListStatus({ ...args, status: "canceled" })).toBe(
      "canceled",
    );
    expect(getEventListStatus({ ...args, status: "unconfirmed" })).toBe(
      "unconfirmed",
    );
  });
});

describe("getEventPhase", () => {
  const allDay = {
    status: "confirmed" as const,
    start: new Date("2026-06-26T00:00:00Z"),
    end: new Date("2026-06-27T00:00:00Z"),
    allDay: true,
  };
  const phaseAt = (timeZone: string | null, now: string) =>
    getEventPhase({ ...allDay, timeZone, now: new Date(now) });

  it("starts an all-day event at midnight in its own zone", () => {
    expect(phaseAt("America/New_York", "2026-06-26T03:59:59Z")).toBe(
      "upcoming",
    );
    expect(phaseAt("America/New_York", "2026-06-26T04:00:00Z")).toBe(
      "inProgress",
    );
    expect(phaseAt("Asia/Tokyo", "2026-06-25T14:59:59Z")).toBe("upcoming");
    expect(phaseAt("Asia/Tokyo", "2026-06-25T15:00:00Z")).toBe("inProgress");
  });

  it("ends an all-day event after its last day in its own zone", () => {
    expect(phaseAt("America/New_York", "2026-06-27T03:59:59Z")).toBe(
      "inProgress",
    );
    expect(phaseAt("America/New_York", "2026-06-27T04:00:01Z")).toBe("ended");
  });

  it("uses UTC for an all-day event with no zone", () => {
    expect(phaseAt(null, "2026-06-25T23:59:59Z")).toBe("upcoming");
    expect(phaseAt(null, "2026-06-26T00:00:00Z")).toBe("inProgress");
  });

  // Clocks in Cairo go from 00:00 to 01:00 on 30 April 2027.
  it("starts at the first moment of a day whose midnight is skipped", () => {
    const event = {
      ...allDay,
      start: new Date("2027-04-30T00:00:00Z"),
      end: new Date("2027-05-01T00:00:00Z"),
      timeZone: "Africa/Cairo",
    };
    expect(
      getEventPhase({ ...event, now: new Date("2027-04-29T21:59:59Z") }),
    ).toBe("upcoming");
    expect(
      getEventPhase({ ...event, now: new Date("2027-04-29T22:00:00Z") }),
    ).toBe("inProgress");
  });

  it("ignores the zone for a timed event", () => {
    const timed = {
      ...allDay,
      allDay: false,
      start,
      end,
      timeZone: "Asia/Tokyo",
    };
    expect(
      getEventPhase({ ...timed, now: new Date("2026-06-26T12:59:59Z") }),
    ).toBe("upcoming");
    expect(getEventPhase({ ...timed, now: start })).toBe("inProgress");
  });
});

describe("getRegistrationRefusal", () => {
  const event = {
    status: "confirmed" as const,
    start,
    end,
    allDay: false,
    timeZone: "Europe/London",
    deletedAt: null,
    capacity: 3,
    registrationOpen: true,
  };
  const now = new Date("2026-06-26T12:00:00Z");

  it.each([
    ["a space is left", {}, 2, null],
    ["the last space is taken", {}, 3, "full"],
    ["the limit was lowered below the number registered", {}, 5, "full"],
    ["the limit is zero", { capacity: 0 }, 0, "full"],
    ["there is no limit", { capacity: null }, 500, null],
    ["registration is closed", { registrationOpen: false }, 0, "closed"],
    ["the event is canceled", { status: "canceled" as const }, 0, "closed"],
    ["it is closed and full", { registrationOpen: false }, 3, "closed"],
    ["the event is deleted", { deletedAt: now }, 0, "not_found"],
  ])("when %s", (_, changes, acceptedCount, expected) => {
    expect(
      getRegistrationRefusal({
        event: { ...event, ...changes },
        acceptedCount,
        now,
      }),
    ).toBe(expected);
  });

  it("closes when the event starts", () => {
    expect(
      getRegistrationRefusal({ event, acceptedCount: 0, now: start }),
    ).toBe("closed");
  });

  it("finds nothing to register for when the event is missing", () => {
    expect(getRegistrationRefusal({ event: null, acceptedCount: 0, now })).toBe(
      "not_found",
    );
  });
});

describe("toPollEvents", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const timed = (
    id: string,
    startsAt: string,
    status: "confirmed" | "unconfirmed" | "canceled" = "confirmed",
  ) => ({
    id,
    title: id,
    status,
    start: new Date(startsAt),
    end: new Date(new Date(startsAt).getTime() + 60 * 60_000),
    allDay: false,
    timeZone: "Europe/London",
    userId: "user-1",
  });
  const list = (
    events: Parameters<typeof toPollEvents>[0]["events"],
    timeZone = "UTC",
  ) => toPollEvents({ events, now, timeZone });

  it("lists upcoming events soonest first, then the rest latest first", () => {
    const events = list([
      timed("ended", "2026-12-01T10:00:00Z"),
      timed("later", "2027-02-01T10:00:00Z"),
      timed("canceled", "2027-01-20T10:00:00Z", "canceled"),
      timed("soon", "2027-01-02T10:00:00Z"),
    ]);
    expect(events.map(({ id, phase }) => [id, phase])).toEqual([
      ["soon", "upcoming"],
      ["later", "upcoming"],
      ["canceled", "canceled"],
      ["ended", "past"],
    ]);
  });

  it("counts events in progress and unconfirmed ones as upcoming", () => {
    const events = list([
      timed("in progress", "2026-12-31T11:30:00Z"),
      timed("unconfirmed", "2027-01-02T10:00:00Z", "unconfirmed"),
      timed("unconfirmed and over", "2026-12-02T10:00:00Z", "unconfirmed"),
    ]);
    expect(events.map(({ phase }) => phase)).toEqual([
      "upcoming",
      "upcoming",
      "past",
    ]);
  });

  it("ends an all-day event with the viewer's day", () => {
    const allDay = {
      ...timed("all day", "2026-12-31T00:00:00Z"),
      end: new Date("2027-01-01T00:00:00Z"),
      allDay: true,
      timeZone: null,
    };
    expect(list([allDay], "UTC")[0].phase).toBe("upcoming");
    // Already January 1 there.
    expect(list([allDay], "Pacific/Kiritimati")[0].phase).toBe("past");
  });

  it("ends a timed event with no zone by the viewer's own clock", () => {
    // 11:00 to 12:00 wherever the viewer is. It is 12:00 in UTC now, 04:00 in
    // Los Angeles and 21:00 in Tokyo.
    const morning = {
      ...timed("morning", "2026-12-31T11:00:00Z"),
      timeZone: null,
    };
    expect(list([morning], "UTC")[0].phase).toBe("past");
    expect(list([morning], "America/Los_Angeles")[0].phase).toBe("upcoming");
    // 19:00 to 20:00 is over in Tokyo, though not yet in UTC.
    const evening = {
      ...timed("evening", "2026-12-31T19:00:00Z"),
      timeZone: null,
    };
    expect(list([evening], "UTC")[0].phase).toBe("upcoming");
    expect(list([evening], "Asia/Tokyo")[0].phase).toBe("past");
  });

  it("tells this year's events from the others", () => {
    const events = list([
      timed("next year", "2027-01-02T10:00:00Z"),
      timed("this year", "2026-12-31T15:00:00Z"),
    ]);
    expect(events.map(({ id, isThisYear }) => [id, isThisYear])).toEqual([
      ["this year", true],
      ["next year", false],
    ]);
  });
});
