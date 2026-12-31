import { Effect, Layer } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";

// The mutations schedule webhook dispatch, whose module validates the whole
// environment on import. Stub the env with nothing set.
vi.mock("@/env", () => ({ env: {} }));

const billing = vi.hoisted(() => ({ enabled: true }));

vi.mock("@/features/billing/constants", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get isBillingEnabled() {
    return billing.enabled;
  },
}));

// Holds what runs after the response, for a test to run.
const { mockAfter, mockSendCanceled } = vi.hoisted(() => ({
  mockAfter: vi.fn<(callback: () => unknown) => void>(),
  mockSendCanceled: vi.fn(),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  after: mockAfter,
}));
vi.mock("@rallly/emails/templates/event-canceled", () => ({
  sendEventCanceledEmail: mockSendCanceled,
}));
vi.mock("@/emails/branding", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getInstanceBranding: async () => ({}),
}));

import { CalendarEvents } from "@/features/calendars/entry/service";
import {
  closePoll,
  createPoll,
  deleteInactivePolls,
  reopenPoll,
  setPollMuted,
} from "./mutations";

const {
  mockUpdateMany,
  mockFindFirst,
  mockFindUnique,
  mockUpdate,
  mockCreate,
  mockActivityCreateMany,
  mockEventUpdateMany,
  mockEventFindUniqueOrThrow,
  mockEntryUpdateMany,
  prisma,
} = vi.hoisted(() => {
  const mockUpdateMany = vi.fn();
  const mockFindFirst = vi.fn();
  const mockFindUnique = vi.fn();
  const mockEventUpdateMany = vi.fn();
  const mockEventFindUniqueOrThrow = vi.fn();
  const mockEntryUpdateMany = vi.fn();
  const mockUpdate = vi.fn();
  const mockCreate = vi.fn();
  const mockActivityCreateMany = vi.fn().mockResolvedValue({ count: 1 });
  const client = {
    poll: {
      updateMany: mockUpdateMany,
      findFirst: mockFindFirst,
      findUnique: mockFindUnique,
      update: mockUpdate,
      create: mockCreate,
    },
    scheduledEvent: {
      updateMany: mockEventUpdateMany,
      findUniqueOrThrow: mockEventFindUniqueOrThrow,
    },
    calendarEntry: { updateMany: mockEntryUpdateMany },
    pollActivity: {
      createMany: mockActivityCreateMany,
    },
    $queryRaw: vi.fn().mockResolvedValue([{ id: "member-1" }]),
  };
  return {
    mockUpdateMany,
    mockFindFirst,
    mockFindUnique,
    mockUpdate,
    mockCreate,
    mockActivityCreateMany,
    mockEventUpdateMany,
    mockEventFindUniqueOrThrow,
    mockEntryUpdateMany,
    prisma: {
      ...client,
      $transaction: (fn: (tx: typeof client) => unknown) => fn(client),
    },
  };
});

vi.mock("@rallly/database", () => ({ prisma }));

const run = <A, E>(effect: Effect.Effect<A, E, Database>) =>
  Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma as never))),
  );

const NOW = new Date("2026-07-21T12:00:00Z");

const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

type DeleteWhere = {
  deleted: boolean;
  options: { none: { startTime: { gt: Date } } };
  OR: [{ spaceId: null }, { space: { tier: { not: string } } }];
  updatedAt: { lt: Date };
  participants: { none: { updatedAt: { gte: Date } } };
  comments: { none: { createdAt: { gte: Date } } };
};

async function capturedWhere() {
  await run(deleteInactivePolls());
  const args = mockUpdateMany.mock.calls[0][0] as { where: DeleteWhere };
  return args.where;
}

/**
 * Evaluates the query's where clause against a poll the way Prisma would,
 * so the tests exercise the retention rule rather than the query's shape.
 */
function wouldDelete(
  where: DeleteWhere,
  poll: {
    optionStartTimes: Date[];
    spaceTier: "hobby" | "pro" | null;
    updatedAt: Date;
    participantUpdatedAts?: Date[];
    commentCreatedAts?: Date[];
  },
) {
  if (poll.optionStartTimes.some((t) => t > where.options.none.startTime.gt)) {
    return false;
  }
  if (poll.spaceTier === where.OR[1].space.tier.not) {
    return false;
  }
  if (!(poll.updatedAt < where.updatedAt.lt)) {
    return false;
  }
  if (
    (poll.participantUpdatedAts ?? []).some(
      (t) => t >= where.participants.none.updatedAt.gte,
    )
  ) {
    return false;
  }
  if (
    (poll.commentCreatedAts ?? []).some(
      (t) => t >= where.comments.none.createdAt.gte,
    )
  ) {
    return false;
  }
  return true;
}

describe("deleteInactivePolls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockUpdateMany.mockResolvedValue({ count: 0 });
    return () => vi.useRealTimers();
  });

  it("keeps a poll whose dates passed less than 30 days ago even with no activity for 30+ days", async () => {
    const where = await capturedWhere();
    expect(
      wouldDelete(where, {
        optionStartTimes: [daysAgo(45), daysAgo(15)],
        spaceTier: "hobby",
        updatedAt: daysAgo(60),
      }),
    ).toBe(false);
  });

  it("deletes a poll whose dates passed more than 30 days ago with no activity for 30+ days on a non pro space", async () => {
    const where = await capturedWhere();
    expect(
      wouldDelete(where, {
        optionStartTimes: [daysAgo(45), daysAgo(31)],
        spaceTier: "hobby",
        updatedAt: daysAgo(31),
      }),
    ).toBe(true);
  });

  it("keeps a poll with recent participant or comment activity even if all dates passed more than 30 days ago", async () => {
    const where = await capturedWhere();
    expect(
      wouldDelete(where, {
        optionStartTimes: [daysAgo(45)],
        spaceTier: "hobby",
        updatedAt: daysAgo(60),
        participantUpdatedAts: [daysAgo(5)],
      }),
    ).toBe(false);
    expect(
      wouldDelete(where, {
        optionStartTimes: [daysAgo(45)],
        spaceTier: "hobby",
        updatedAt: daysAgo(60),
        commentCreatedAts: [daysAgo(5)],
      }),
    ).toBe(false);
  });

  it("keeps polls on pro spaces", async () => {
    const where = await capturedWhere();
    expect(
      wouldDelete(where, {
        optionStartTimes: [daysAgo(45)],
        spaceTier: "pro",
        updatedAt: daysAgo(60),
      }),
    ).toBe(false);
  });

  it("deletes nothing when billing is disabled", async () => {
    billing.enabled = false;
    try {
      expect(await run(deleteInactivePolls())).toBe(0);
      expect(mockUpdateMany).not.toHaveBeenCalled();
    } finally {
      billing.enabled = true;
    }
  });

  it("marks matching polls as deleted with a deletion timestamp", async () => {
    await run(deleteInactivePolls());
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { deleted: true, deletedAt: NOW },
      }),
    );
  });
});

describe("closePoll", () => {
  const spaceId = "space-1" as AuthorizedSpaceId;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null and does not update when the poll is not found", async () => {
    mockFindFirst.mockResolvedValue(null);

    const result = await run(closePoll({ pollId: "missing", spaceId }));

    expect(result).toBeNull();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  const openPoll = {
    id: "p1",
    status: "open",
    conferencing: null,
    _count: { participants: 2 },
  };
  const closedPoll = {
    id: "p1",
    status: "closed",
    conferencing: null,
    _count: { participants: 2 },
  };

  it("closes an open poll with closedReason manual", async () => {
    mockFindFirst.mockResolvedValue(openPoll);
    mockUpdate.mockResolvedValue(closedPoll);

    const result = await run(closePoll({ pollId: "p1", spaceId }));

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p1" },
        data: { status: "closed", closedReason: "manual" },
      }),
    );
    expect(result).toEqual({
      id: "p1",
      status: "closed",
      conferencing: null,
      participantCount: 2,
    });
  });

  it("is idempotent and does not update an already-closed poll", async () => {
    mockFindFirst.mockResolvedValue(closedPoll);

    const result = await run(closePoll({ pollId: "p1", spaceId }));

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockActivityCreateMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      id: "p1",
      status: "closed",
      conferencing: null,
      participantCount: 2,
    });
  });

  it("leaves a scheduled poll unchanged", async () => {
    mockFindFirst.mockResolvedValue({ ...openPoll, status: "scheduled" });

    const result = await run(closePoll({ pollId: "p1", spaceId }));

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockActivityCreateMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      id: "p1",
      status: "scheduled",
      conferencing: null,
      participantCount: 2,
    });
  });

  it("records a poll_closed activity alongside the close", async () => {
    mockFindFirst.mockResolvedValue(openPoll);
    mockUpdate.mockResolvedValue(closedPoll);

    await run(closePoll({ pollId: "p1", spaceId, userId: "u1" }));

    expect(mockActivityCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          pollId: "p1",
          type: "poll_closed",
          userId: "u1",
          payload: { reason: "manual" },
        }),
      ],
    });
  });

  it("scopes the lookup to the space and excludes deleted polls", async () => {
    mockFindFirst.mockResolvedValue(null);

    await run(closePoll({ pollId: "p1", spaceId }));

    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p1", spaceId, deletedAt: null },
      }),
    );
  });
});

describe("reopenPoll", () => {
  // The event has no calendar entry, so nothing reaches a calendar.
  const noCalendar = Layer.succeed(
    CalendarEvents,
    CalendarEvents.of({
      create: () => Effect.die("not used"),
      remove: () => Effect.die("not used"),
    }),
  );
  const reopen = (eventId?: string | null) =>
    run(
      reopenPoll({
        pollId: "p1",
        eventId,
        user: { id: "u1", name: "Ada", email: "ada@example.com" },
      }).pipe(Effect.provide(noCalendar)),
    );
  // No owner, so the open poll limit does not apply.
  const poll = (status: string, liveEventId: string | null) => ({
    status,
    events: liveEventId ? [{ id: liveEventId }] : [],
    userId: null,
    spaceId: null,
    user: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockEventUpdateMany.mockResolvedValue({ count: 1 });
    mockEntryUpdateMany.mockResolvedValue({ count: 0 });
  });

  it("cancels the event the member confirmed and notifies its guests", async () => {
    mockFindUnique.mockResolvedValue(poll("scheduled", "event-1"));
    const guest = (inviteeName: string, status: string) => ({
      inviteeName,
      inviteeEmail: `${inviteeName.toLowerCase()}@example.com`,
      inviteeTimeZone: "Europe/London",
      inviteeLocale: "en",
      onGuestList: true,
      status,
    });
    mockEventFindUniqueOrThrow.mockResolvedValue({
      id: "event-1",
      uid: "event-1@rallly.co",
      sequence: 1,
      title: "Planning",
      description: null,
      start: new Date("2026-08-01T10:00:00Z"),
      end: new Date("2026-08-01T11:00:00Z"),
      allDay: false,
      timeZone: "Europe/London",
      location: null,
      conferencing: null,
      calendarEntry: null,
      invites: [guest("Jessie", "accepted"), guest("Sam", "declined")],
      space: { tier: "hobby", selfManagedParticipantEmails: false },
    });

    expect(await reopen("event-1")).toEqual({
      ok: true,
      canceledEventId: "event-1",
      notificationsFailed: false,
    });
    expect(mockEventUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "event-1", status: { not: "canceled" } },
      data: { status: "canceled", sequence: { increment: 1 } },
    });
    await Promise.allSettled(
      mockAfter.mock.calls.map(async ([callback]) => callback()),
    );
    expect(mockSendCanceled).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: "jessie@example.com" }),
    );
  });

  it.each([
    [
      "was booked while it showed as closed",
      poll("scheduled", "event-1"),
      undefined,
    ],
    ["was booked again", poll("scheduled", "event-2"), "event-1"],
    [
      "was booked again after the page refreshed",
      poll("scheduled", "event-2"),
      null,
    ],
    ["is already open", poll("open", null), "event-1"],
    ["is already open and the page refreshed", poll("open", null), null],
  ])("changes nothing when the poll %s", async (_, current, eventId) => {
    mockFindUnique.mockResolvedValue(current);

    await expect(reopen(eventId)).rejects.toMatchObject({
      _tag: "PollChangedError",
    });
    expect(mockUpdateMany).not.toHaveBeenCalled();
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    expect(mockActivityCreateMany).not.toHaveBeenCalled();
  });

  it("reopens a closed poll without an event", async () => {
    mockFindUnique.mockResolvedValue(poll("closed", null));

    expect(await reopen()).toMatchObject({ ok: true, canceledEventId: null });
    expect(mockUpdateMany).toHaveBeenCalledOnce();
  });

  it("succeeds without recording a reopen when a closed poll was already reopened", async () => {
    mockFindUnique.mockResolvedValue(poll("open", null));
    mockUpdateMany.mockResolvedValue({ count: 0 });

    expect(await reopen()).toMatchObject({ ok: true, canceledEventId: null });
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    expect(mockActivityCreateMany).not.toHaveBeenCalled();
  });
});

describe("setPollMuted", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("scopes the update to the owner and excludes deleted polls", async () => {
    mockUpdateMany.mockResolvedValue({ count: 1 });

    const result = await run(
      setPollMuted({
        pollId: "p1",
        userId: "u1",
        muted: true,
      }),
    );

    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: "p1", userId: "u1", deletedAt: null },
      data: { muted: true },
    });
    expect(result).toEqual({ ok: true });
  });

  it("returns notFound when no poll matches the owner scope", async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });

    const result = await run(
      setPollMuted({
        pollId: "p1",
        userId: "not-the-owner",
        muted: true,
      }),
    );

    expect(result).toEqual({ ok: false, reason: "notFound" });
  });
});

describe("createPoll", () => {
  const spaceId = "space-1" as AuthorizedSpaceId;
  const timedOption = {
    startTime: new Date("2027-03-01T09:00:00Z"),
    duration: 60,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockImplementation(({ data }) =>
      Promise.resolve({
        ...data,
        conferencing: null,
        _count: { participants: 0 },
      }),
    );
  });

  const createdData = () =>
    (mockCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;

  it("stores the display zone on a non floating time poll", async () => {
    await run(
      createPoll({
        userId: "u1",
        title: "Planning",
        spaceId,
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
        options: [timedOption],
      }),
    );

    expect(createdData()).toMatchObject({
      timeZone: "Europe/London",
      displayTimeZone: "Europe/London",
      floating: false,
    });
  });

  it("stores no display zone when viewers see their own zone", async () => {
    await run(
      createPoll({
        userId: "u1",
        title: "Planning",
        spaceId,
        timeZone: "Europe/London",
        displayTimeZone: null,
        options: [timedOption],
      }),
    );

    expect(createdData()).toMatchObject({
      timeZone: "Europe/London",
      displayTimeZone: null,
      floating: false,
    });
  });

  it("stores a date only poll as non floating with no display zone", async () => {
    await run(
      createPoll({
        userId: "u1",
        title: "Planning",
        spaceId,
        options: [{ startTime: new Date("2027-03-01T00:00:00Z"), duration: 0 }],
      }),
    );

    expect(createdData()).toMatchObject({
      floating: false,
      displayTimeZone: null,
    });
  });

  it("never marks a time poll with no entry zone as floating", async () => {
    await run(
      createPoll({
        userId: "u1",
        title: "Planning",
        spaceId,
        options: [timedOption],
      }),
    );

    expect(createdData()).toMatchObject({
      timeZone: "UTC",
      floating: false,
      displayTimeZone: null,
      options: { createMany: { data: [timedOption] } },
    });
  });

  it("keeps a pinned display zone when the times came with offsets", async () => {
    await run(
      createPoll({
        userId: "u1",
        title: "Planning",
        spaceId,
        displayTimeZone: "Europe/Paris",
        options: [timedOption],
      }),
    );

    expect(createdData()).toMatchObject({
      floating: false,
      displayTimeZone: "Europe/Paris",
    });
  });
});
