import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { nanoid } from "@rallly/utils/nanoid";
import { Effect, Layer } from "effect";
import {
  createCalendarEntry,
  createCalendarEntryAfterBooking,
  recordCalendarEntry,
  removeCalendarEntry,
  requestCalendarEntryRemoval,
  syncCalendarEntries,
} from "@/features/calendars/entry/mutations";
import {
  AllowCalendarEventCreation,
  CalendarEvents,
  CalendarRequestError,
} from "@/features/calendars/entry/service";
import type {
  CalendarEventInput,
  CalendarRequestFailure,
} from "@/features/calendars/types";
import { Database, transaction } from "@/lib/effect/db";
import { createUserInDb, fromNow } from "./test-utils";

// The entry's states, exercised directly against the database with a stand-in
// for the calendar provider.

const runId = Date.now().toString(36);
const url = "https://calendar.example.com/event";
const hostEmail = `calendar-entries-${runId}@example.com`;
let userId: string;
let spaceId: string;

test.beforeAll(async () => {
  const user = await createUserInDb({
    email: hostEmail,
    name: "Calendar Host",
  });
  userId = user.id;
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  spaceId = space.id;
});

test.afterAll(async () => {
  // Unset when the setup failed, and Prisma drops an undefined filter: the
  // deletes would then empty both tables.
  if (!userId) {
    return;
  }
  await prisma.queuedEmail.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

/** A calendar that answers every request the same way and keeps what it got. */
function calendarThat({
  create,
  remove,
  onCreate,
}: {
  /** One answer for every request, or one for each in turn. */
  create?: CalendarRequestFailure | CalendarRequestFailure[];
  remove?: CalendarRequestFailure;
  onCreate?: () => Promise<unknown>;
} = {}) {
  const created: CalendarEventInput[] = [];
  const targets: { providerAccountId: string; calendarId: string }[] = [];
  const removed: { eventId: string; notifyGuests: boolean }[] = [];
  const layer = Layer.succeed(
    CalendarEvents,
    CalendarEvents.of({
      create: ({ target, event }) =>
        Effect.gen(function* () {
          targets.push(target);
          created.push(event);
          if (onCreate) {
            yield* Effect.promise(onCreate);
          }
          const reason = Array.isArray(create)
            ? create[created.length - 1]
            : create;
          if (reason) {
            return yield* new CalendarRequestError({ reason });
          }
          return { url };
        }),
      remove: ({ eventId, notifyGuests }) =>
        Effect.gen(function* () {
          removed.push({ eventId, notifyGuests });
          if (remove) {
            return yield* new CalendarRequestError({ reason: remove });
          }
        }),
    }),
  );
  return { layer, created, targets, removed };
}

type Calendar = ReturnType<typeof calendarThat>;

function run<A, E>(
  effect: Effect.Effect<A, E, Database | CalendarEvents>,
  calendar: Calendar = calendarThat(),
  {
    allowCreation = () => true,
    client = prisma,
  }: {
    allowCreation?: (email: string) => boolean;
    client?: typeof prisma;
  } = {},
) {
  return Effect.runPromise(
    effect.pipe(
      Effect.provideService(AllowCalendarEventCreation, allowCreation),
      Effect.provide(
        Layer.mergeAll(
          Database.layer(() => client),
          calendar.layer,
        ),
      ),
    ),
  );
}

/** A booked event with two guests to invite and one participant left out. */
async function bookEvent({
  floating = false,
  hideAttendees = true,
  showGuestList = false,
} = {}) {
  const scheduledEventId = nanoid();
  const invites = ["ada", "grace", "left-out"].map((name) => ({
    uid: nanoid(),
    token: nanoid(32),
    inviteeName: name,
    inviteeEmail: `${name}@example.com`,
    onGuestList: name !== "left-out",
  }));
  await prisma.scheduledEvent.create({
    data: {
      id: scheduledEventId,
      uid: `${scheduledEventId}@rallly.co`,
      userId,
      spaceId,
      title: "Team offsite",
      // A floating time is stored as its wall clock, read as UTC.
      start: floating
        ? new Date("2027-07-01T09:00:00Z")
        : fromNow({ days: 1, startOfHour: true }),
      end: floating
        ? new Date("2027-07-01T10:00:00Z")
        : fromNow({ days: 2, startOfHour: true }),
      timeZone: floating ? null : "Europe/London",
      hideAttendees,
      invites: { createMany: { data: invites } },
    },
  });
  await run(
    transaction(
      recordCalendarEntry({
        scheduledEventId,
        userId,
        timeZone: "Europe/Malta",
        showGuestList,
        destination: {
          provider: "google",
          providerAccountId: "account",
          providerCalendarId: "calendar",
        },
      }),
    ),
  );
  return {
    scheduledEventId,
    guestUids: invites.filter((i) => i.onGuestList).map((i) => i.uid),
  };
}

const getEntry = (scheduledEventId: string) =>
  prisma.calendarEntry.findUniqueOrThrow({ where: { scheduledEventId } });

const queuedSubjects = async (batchId: string) =>
  (
    await prisma.queuedEmail.findMany({
      where: { batchId },
      select: { kind: true, subjectId: true },
    })
  ).map(({ kind, subjectId }) => `${kind}:${subjectId}`);

const cancel = (scheduledEventId: string, notifyGuests = true) =>
  run(
    transaction(
      requestCalendarEntryRemoval({
        scheduledEventIds: [scheduledEventId],
        notifyGuests,
      }),
    ),
  );

test("Google invites only the guests the host chose, and Rallly emails nobody", async () => {
  const { scheduledEventId } = await bookEvent();
  const calendar = calendarThat();

  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar),
  ).toEqual({ status: "created", guestCount: 2 });

  expect(calendar.created).toHaveLength(1);
  expect(calendar.targets[0]).toMatchObject({
    providerAccountId: "account",
    calendarId: "calendar",
  });
  expect(calendar.created[0].guests.map((guest) => guest.name).sort()).toEqual([
    "ada",
    "grace",
  ]);
  expect(await getEntry(scheduledEventId)).toMatchObject({
    status: "created",
    url,
  });
  expect(await queuedSubjects(scheduledEventId)).toEqual([]);

  // A repeat finds it settled.
  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar),
  ).toEqual({ status: "none" });
  expect(calendar.created).toHaveLength(1);
});

test("the guests see each other only when the host chose that", async () => {
  const calendar = calendarThat();
  await run(createCalendarEntry(await bookEvent()), calendar);
  // An event booked before hosts were asked: its attendees were never hidden,
  // but nobody agreed to share their emails.
  await run(
    createCalendarEntry(await bookEvent({ hideAttendees: false })),
    calendar,
  );
  await run(
    createCalendarEntry(
      await bookEvent({ hideAttendees: false, showGuestList: true }),
    ),
    calendar,
  );
  expect(calendar.created.map((event) => event.showGuestList)).toEqual([
    false,
    false,
    true,
  ]);
});

test("Rallly sends the invites when access was revoked", async () => {
  const { scheduledEventId, guestUids } = await bookEvent();

  expect(
    await run(
      createCalendarEntry({ scheduledEventId }),
      calendarThat({ create: "access_revoked" }),
    ),
  ).toEqual({ status: "failed", reason: "access_revoked" });

  expect(await getEntry(scheduledEventId)).toMatchObject({
    status: "failed",
    failureReason: "access_revoked",
  });
  expect((await queuedSubjects(scheduledEventId)).sort()).toEqual(
    guestUids.map((uid) => `scheduled_event_invite:${uid}`).sort(),
  );
});

test("an event Google may have created without answering is removed quietly", async () => {
  const { scheduledEventId, guestUids } = await bookEvent();
  const calendar = calendarThat({ create: "unreachable" });

  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar),
  ).toMatchObject({ status: "failed" });
  // Tried once more before giving up.
  expect(calendar.created).toHaveLength(2);
  expect(await queuedSubjects(scheduledEventId)).toHaveLength(guestUids.length);

  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { nextAttemptAt: new Date(0) },
  });
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "removed",
  );
  expect(calendar.removed).toEqual([
    expect.objectContaining({ notifyGuests: false }),
  ]);
});

test("an unanswered request is not forgotten when the next one is refused", async () => {
  const { scheduledEventId } = await bookEvent();

  expect(
    await run(
      createCalendarEntry({ scheduledEventId }),
      calendarThat({ create: ["unreachable", "access_revoked"] }),
    ),
  ).toEqual({ status: "failed", reason: "access_revoked" });
  expect(await getEntry(scheduledEventId)).toMatchObject({
    status: "removing",
    failureReason: "access_revoked",
    notifyGuests: false,
  });
});

test("a repeat that is refused still removes what the first run may have created", async () => {
  const { scheduledEventId } = await bookEvent();
  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { claimedAt: new Date(0) },
  });

  await run(syncCalendarEntries(), calendarThat({ create: "refused" }));
  expect(await getEntry(scheduledEventId)).toMatchObject({
    status: "removing",
    failureReason: "refused",
  });
});

test("an event created after another run gave up on it is removed", async () => {
  const { scheduledEventId, guestUids } = await bookEvent();
  const calendar: Calendar = calendarThat({
    // Another run fails, and its removal finds nothing yet.
    onCreate: async () => {
      await run(
        createCalendarEntry({ scheduledEventId }),
        calendarThat({ create: "unreachable" }),
      );
      await prisma.calendarEntry.update({
        where: { scheduledEventId },
        data: { nextAttemptAt: new Date(0) },
      });
      await run(removeCalendarEntry({ scheduledEventId }));
    },
  });

  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar),
  ).toEqual({ status: "none" });
  expect(calendar.removed).toEqual([
    expect.objectContaining({ notifyGuests: false }),
  ]);
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "removed" });
  expect(await queuedSubjects(scheduledEventId)).toHaveLength(guestUids.length);
});

test("a floating time keeps the zone it was booked in", async () => {
  const { scheduledEventId } = await bookEvent({ floating: true });
  const calendar = calendarThat();
  await run(createCalendarEntry({ scheduledEventId }), calendar);
  expect(calendar.created[0]).toMatchObject({
    timeZone: "Europe/Malta",
    // Two hours ahead of UTC in July.
    start: new Date("2027-07-01T07:00:00Z"),
    end: new Date("2027-07-01T08:00:00Z"),
  });
});

test("canceling removes the event once", async () => {
  const { scheduledEventId } = await bookEvent();
  const calendar = calendarThat();
  await run(createCalendarEntry({ scheduledEventId }), calendar);

  await cancel(scheduledEventId);
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "removed",
  );
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "none",
  );
  expect(calendar.removed).toEqual([
    {
      eventId: Buffer.from(scheduledEventId).toString("hex"),
      notifyGuests: true,
    },
  ]);
});

test("a removal Google does not answer is tried again by the scheduled run", async () => {
  const { scheduledEventId } = await bookEvent();
  await run(createCalendarEntry({ scheduledEventId }));
  await cancel(scheduledEventId, false);

  expect(
    await run(
      removeCalendarEntry({ scheduledEventId }),
      calendarThat({ remove: "unreachable" }),
    ),
  ).toBe("retrying");

  // Not due yet.
  const calendar = calendarThat();
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "none",
  );

  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { nextAttemptAt: new Date(0) },
  });
  await run(syncCalendarEntries(), calendar);
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "removed" });
  expect(calendar.removed).toContainEqual(
    expect.objectContaining({ notifyGuests: false }),
  );
});

test("the host is asked to delete an event Rallly can no longer reach", async () => {
  const { scheduledEventId } = await bookEvent();
  await run(createCalendarEntry({ scheduledEventId }));
  await cancel(scheduledEventId);

  expect(
    await run(
      removeCalendarEntry({ scheduledEventId }),
      calendarThat({ remove: "access_revoked" }),
    ),
  ).toBe("failed");

  const entry = await getEntry(scheduledEventId);
  expect(entry.status).toBe("remove_failed");
  expect(await queuedSubjects(entry.id)).toEqual([
    `calendar_event_not_removed:${entry.id}`,
  ]);
});

test("an event canceled while Google creates it does not stay in the calendar", async () => {
  const { scheduledEventId } = await bookEvent();
  const calendar: Calendar = calendarThat({
    // The cancellation finds nothing to remove yet.
    onCreate: async () => {
      await cancel(scheduledEventId);
      await run(removeCalendarEntry({ scheduledEventId }));
    },
  });

  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar),
  ).toEqual({ status: "none" });
  expect(calendar.removed).toHaveLength(1);
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "removed" });
  expect(await queuedSubjects(scheduledEventId)).toEqual([]);
});

test("canceling an event whose create was cut off still removes it", async () => {
  const { scheduledEventId } = await bookEvent();
  await cancel(scheduledEventId);
  const calendar = calendarThat();

  // The create may still be in flight, so nothing found now proves nothing.
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "none",
  );
  expect(calendar.removed).toHaveLength(0);
  const { nextAttemptAt } = await getEntry(scheduledEventId);
  expect(nextAttemptAt?.getTime()).toBeGreaterThan(Date.now());

  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { nextAttemptAt: new Date(0) },
  });
  expect(await run(removeCalendarEntry({ scheduledEventId }), calendar)).toBe(
    "removed",
  );
});

test("a space that took over its emails has Google tell nobody", async () => {
  const pending = await bookEvent();
  const booked = await bookEvent();
  await run(createCalendarEntry(booked));
  await cancel(booked.scheduledEventId);
  await prisma.space.update({
    where: { id: spaceId },
    data: { tier: "pro", selfManagedParticipantEmails: true },
  });
  try {
    const calendar = calendarThat();
    expect(await run(createCalendarEntry(pending), calendar)).toEqual({
      status: "created",
      guestCount: 0,
    });
    expect(calendar.created[0].guests).toEqual([]);

    await run(removeCalendarEntry(booked), calendar);
    expect(calendar.removed).toEqual([
      expect.objectContaining({ notifyGuests: false }),
    ]);
  } finally {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "hobby", selfManagedParticipantEmails: false },
    });
  }
});

test("a host banned since the booking invites nobody through Google", async () => {
  const { scheduledEventId } = await bookEvent();
  await prisma.user.update({ where: { id: userId }, data: { banned: true } });
  try {
    const calendar = calendarThat();
    await run(createCalendarEntry({ scheduledEventId }), calendar);
    expect(calendar.created[0].guests).toEqual([]);
  } finally {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: false },
    });
  }
});

test("with calendar events turned off, Rallly sends the invites that were waiting", async () => {
  const { scheduledEventId, guestUids } = await bookEvent();
  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { claimedAt: new Date(0) },
  });
  const calendar = calendarThat();
  await run(syncCalendarEntries(), calendar, { allowCreation: () => false });

  expect(calendar.created).toHaveLength(0);
  // The run that was cut off may have created it.
  expect(await getEntry(scheduledEventId)).toMatchObject({
    status: "removing",
    notifyGuests: false,
  });
  expect(await queuedSubjects(scheduledEventId)).toHaveLength(guestUids.length);
});

test("a poll handed over since the booking stays out of the previous owner's calendar", async () => {
  const { scheduledEventId, guestUids } = await bookEvent();
  const newOwner = await createUserInDb({
    email: `calendar-entries-new-owner-${nanoid()}@example.com`,
    name: "New Owner",
  });
  try {
    await prisma.poll.create({
      data: {
        id: nanoid(),
        title: "Team offsite",
        userId: newOwner.id,
        spaceId,
        scheduledEventId,
        status: "scheduled",
      },
    });
    const calendar = calendarThat();
    await run(createCalendarEntry({ scheduledEventId }), calendar);

    expect(calendar.created).toHaveLength(0);
    expect(await getEntry(scheduledEventId)).toMatchObject({
      status: "failed",
    });
    expect(await queuedSubjects(scheduledEventId)).toHaveLength(
      guestUids.length,
    );
  } finally {
    await prisma.user.delete({ where: { id: newOwner.id } });
  }
});

test("whether an event may be created depends on its host", async () => {
  const { scheduledEventId } = await bookEvent();
  const calendar = calendarThat();

  expect(
    await run(createCalendarEntry({ scheduledEventId }), calendar, {
      allowCreation: (email) => email === hostEmail,
    }),
  ).toMatchObject({ status: "created" });
  expect(calendar.created).toHaveLength(1);
});

test("an event already canceled is not created", async () => {
  const { scheduledEventId } = await bookEvent();
  await prisma.scheduledEvent.update({
    where: { id: scheduledEventId },
    data: { status: "canceled" },
  });
  const calendar = calendarThat();
  await run(createCalendarEntry({ scheduledEventId }), calendar);
  expect(calendar.created).toHaveLength(0);
});

test("a booking whose calendar result was not saved is pending, and is finished later", async () => {
  const { scheduledEventId } = await bookEvent();
  const failing = prisma.$extends({
    query: {
      calendarEntry: {
        updateMany: () => Promise.reject(new Error("Connection lost")),
      },
    },
  }) as unknown as typeof prisma;

  expect(
    await run(
      createCalendarEntryAfterBooking({ scheduledEventId }),
      calendarThat(),
      { client: failing },
    ),
  ).toEqual({ status: "pending" });
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "pending" });

  await run(createCalendarEntry({ scheduledEventId, isRepeat: true }));
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "created" });
});

test("the scheduled run finishes a booking whose server stopped", async () => {
  const { scheduledEventId } = await bookEvent();
  const calendar = calendarThat();
  const isOurs = (event: CalendarEventInput) =>
    event.id === Buffer.from(scheduledEventId).toString("hex");

  // The booking may still be waiting for Google.
  await run(syncCalendarEntries(), calendar);
  expect(calendar.created.filter(isOurs)).toHaveLength(0);

  await prisma.calendarEntry.update({
    where: { scheduledEventId },
    data: { claimedAt: new Date(0) },
  });
  await run(syncCalendarEntries(), calendar);
  expect(calendar.created.filter(isOurs)).toHaveLength(1);
  expect(await getEntry(scheduledEventId)).toMatchObject({ status: "created" });
});
