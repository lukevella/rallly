import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { nanoid } from "@rallly/utils/nanoid";
import { Effect, Layer } from "effect";
import {
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
} from "@/features/calendars/constants";
import {
  syncCalendars,
  syncStaleCalendars,
} from "@/features/calendars/mutations";
import { CalendarProvider } from "@/features/calendars/service";
import type { CalendarInfo } from "@/features/calendars/types";
import { CalendarProviderError } from "@/features/calendars/types";
import { saveOAuthCredentials } from "@/features/credentials/mutations";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

// Exercised directly against the database with a stand-in for the provider.

const HOUR_MS = 60 * 60_000;
const email = `calendar-list-sync-${Date.now().toString(36)}@example.com`;
let userId: string;

test.beforeAll(async () => {
  userId = (await createUserInDb({ email, name: "Calendar Host" })).id;
});

test.afterAll(async () => {
  if (userId) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
});

const owned = (id: string, name = id): CalendarInfo => ({
  id,
  name,
  isPrimary: false,
  isSelected: false,
  isDeleted: false,
  isWritable: true,
  _rawData: { accessRole: "owner" },
});

/** A provider with these calendars, or one that doesn't answer. */
function providerWith(
  calendars: CalendarInfo[] | null,
  { beforeAnswer }: { beforeAnswer?: () => Promise<unknown> } = {},
) {
  const requests = { count: 0 };
  const layer = Layer.succeed(
    CalendarProvider,
    CalendarProvider.of({
      connect: () =>
        Effect.succeed({
          listCalendars: () =>
            Effect.gen(function* () {
              requests.count += 1;
              if (beforeAnswer) {
                yield* Effect.promise(beforeAnswer);
              }
              if (!calendars) {
                return yield* new CalendarProviderError({
                  reason: "unreachable",
                  details: {},
                  cause: new Error("No answer"),
                });
              }
              return calendars;
            }),
          listBusyTimes: () => Effect.die("unused"),
          listBusyEvents: () => Effect.die("unused"),
          createEvent: () => Effect.die("unused"),
          removeEvent: () => Effect.die("unused"),
        }),
    }),
  );
  return { layer, requests };
}

const sync = (
  provider: ReturnType<typeof providerWith>,
  params: { connectionIds?: string[]; userId?: string } = {},
) =>
  Effect.runPromise(
    syncStaleCalendars({ userId, maxAgeMs: HOUR_MS, ...params }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Database.layer(() => prisma),
          provider.layer,
        ),
      ),
    ),
  );

/** Connects an account with the calendars "kept" and "gone", the default. */
async function connect({
  lastSyncStartedAt = null,
  scopes = [...GOOGLE_CALENDAR_SCOPES, GOOGLE_CALENDAR_EVENTS_SCOPE],
}: {
  lastSyncStartedAt?: Date | null;
  scopes?: string[];
} = {}) {
  const providerAccountId = nanoid();
  const credential = await Effect.runPromise(
    saveOAuthCredentials({
      userId,
      provider: "google",
      providerAccountId,
      tokens: { accessToken: "token", scopes },
    }).pipe(Effect.provide(Database.layer(() => prisma))),
  );
  const { id } = await prisma.calendarConnection.create({
    data: {
      userId,
      provider: "google",
      providerAccountId,
      integrationId: "google-calendar",
      email,
      credentialId: credential.id,
      lastSyncStartedAt,
      providerCalendars: {
        createMany: {
          data: ["kept", "gone"].map((name) => ({
            providerCalendarId: name,
            name,
            isSelected: true,
            isWritable: true,
            providerData: { accessRole: "owner" },
          })),
        },
      },
    },
  });
  const gone = await prisma.providerCalendar.findFirstOrThrow({
    where: { calendarConnectionId: id, providerCalendarId: "gone" },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { defaultDestinationCalendarId: gone.id },
  });
  return id;
}

const getCalendars = (connectionId: string) =>
  prisma.providerCalendar.findMany({
    where: { calendarConnectionId: connectionId, isDeleted: false },
    orderBy: { providerCalendarId: "asc" },
    select: { name: true, isSelected: true },
  });

const getDefaultCalendarId = async () =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
    .defaultDestinationCalendarId;

test("a sync drops a deleted calendar and keeps the user's choices", async () => {
  const id = await connect();
  const provider = providerWith([owned("kept", "Renamed"), owned("new")]);

  expect(await sync(provider, { connectionIds: [id] })).toEqual({ synced: 1 });
  expect(await getCalendars(id)).toEqual([
    { name: "Renamed", isSelected: true },
    { name: "new", isSelected: false },
  ]);
  expect(await getDefaultCalendarId()).toBeNull();
});

test("a list synced recently is left alone, and an old one is synced", async () => {
  const provider = providerWith([owned("kept")]);
  const recent = await connect({ lastSyncStartedAt: new Date() });
  const old = await connect({
    lastSyncStartedAt: new Date(Date.now() - 2 * HOUR_MS),
  });

  expect(await sync(provider, { connectionIds: [recent, old] })).toEqual({
    synced: 1,
  });
  expect(await getCalendars(recent)).toHaveLength(2);
  expect(await getCalendars(old)).toHaveLength(1);
});

test("requests at the same time sync a connection once", async () => {
  const id = await connect();
  const provider = providerWith([owned("kept")]);

  await Promise.all(
    [1, 2, 3].map(() => sync(provider, { connectionIds: [id] })),
  );
  expect(provider.requests.count).toBe(1);
});

test("a refresh during a background sync is not undone by its older list", async () => {
  const id = await connect();
  const refreshed = providerWith([owned("gone"), owned("kept"), owned("new")]);
  const slow = providerWith([owned("kept")], {
    beforeAnswer: () =>
      Effect.runPromise(
        syncCalendars({ userId, connectionId: id }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Database.layer(() => prisma),
              refreshed.layer,
            ),
          ),
        ),
      ),
  });

  expect(await sync(slow, { connectionIds: [id] })).toEqual({ synced: 0 });
  expect((await getCalendars(id)).map(({ name }) => name)).toEqual([
    "gone",
    "kept",
    "new",
  ]);
  expect(await getDefaultCalendarId()).not.toBeNull();
});

test("a failed sync keeps the list and isn't repeated right away", async () => {
  const id = await connect();
  const provider = providerWith(null);

  expect(await sync(provider, { connectionIds: [id] })).toEqual({ synced: 0 });
  expect(await sync(provider, { connectionIds: [id] })).toEqual({ synced: 0 });
  expect(provider.requests.count).toBe(1);
  expect(await getCalendars(id)).toHaveLength(2);
  expect(await getDefaultCalendarId()).not.toBeNull();
});

test("an account that has to be connected again, or is someone else's, is skipped", async () => {
  const provider = providerWith([]);
  const revoked = await connect({ scopes: [] });
  const id = await connect();

  await sync(provider, { connectionIds: [revoked] });
  await sync(provider, { connectionIds: [id], userId: "someone-else" });
  expect(provider.requests.count).toBe(0);
});
