import "server-only";

import { createLogger } from "@rallly/logger";
import { Cause, Clock, Data, Effect } from "effect";
import { after } from "next/server";
import { loadCredential } from "@/features/credentials/data";
import {
  batch,
  fromPrisma,
  query,
  transaction,
  txQuery,
} from "@/lib/effect/db";
import { runEffect } from "@/lib/effect/run";
import type { UserInfo } from "@/lib/oauth/types";
import {
  CALENDAR_BACKGROUND_SYNC_TIMEOUT_MS,
  CALENDAR_ERROR_SYNC_INTERVAL_MS,
} from "./constants";
import { CalendarProvider } from "./service";
import { CalendarProviderError } from "./types";
import { isOwnedCalendar, needsReconnect } from "./utils";

const logger = createLogger("calendars");

/** The connection is gone, belongs to another user or lost its credential. */
export class CalendarConnectionNotFoundError extends Data.TaggedError(
  "CalendarConnectionNotFoundError",
) {}

/** The calendar is gone or belongs to another user. */
export class CalendarNotFoundError extends Data.TaggedError(
  "CalendarNotFoundError",
) {}

/** Events can't be created in the calendar: it is shared with the user or deleted. */
export class CalendarNotOwnedError extends Data.TaggedError(
  "CalendarNotOwnedError",
) {}

export const createCalendarConnection = Effect.fn(
  "calendars.createCalendarConnection",
)(function* (params: {
  userId: string;
  provider: string;
  providerAccountId: string;
  integrationId: string;
  credentialId: string;
  displayName: string;
  userInfo: UserInfo;
}) {
  const {
    userId,
    provider,
    credentialId,
    integrationId,
    providerAccountId,
    userInfo,
  } = params;

  return yield* query((db) =>
    db.calendarConnection.upsert({
      where: {
        user_provider_account_unique: {
          userId,
          provider,
          providerAccountId,
        },
      },
      create: {
        userId,
        provider,
        integrationId,
        credentialId,
        providerAccountId,
        email: userInfo.email,
        displayName: params.displayName,
      },
      update: {
        credentialId,
        email: userInfo.email,
      },
    }),
  );
});

export const disconnectCalendarConnection = Effect.fn(
  "calendars.disconnectCalendarConnection",
)(function* (userId: string, id: string) {
  const connection = yield* query((db) =>
    db.calendarConnection.findFirst({
      where: { id, userId },
      select: { id: true, credentialId: true },
    }),
  );

  if (!connection) {
    return yield* new CalendarConnectionNotFoundError();
  }

  // A Google credential can also back a Google Meet connection on the same
  // account, and a Microsoft one a Teams connection, so the credential goes only once nothing references it.
  yield* batch((db) => [
    db.calendarConnection.delete({ where: { id: connection.id } }),
    db.credential.deleteMany({
      where: {
        id: connection.credentialId,
        calendarConnections: { none: {} },
        conferencingConnections: { none: {} },
      },
    }),
  ]);
});

/**
 * Syncs calendars from the provider, including detection of deleted calendars.
 * When a calendar is deleted at the provider, it will be marked as deleted in our database.
 * Returns whether the list was saved.
 */
const syncCalendarList = Effect.fnUntraced(function* ({
  userId,
  connectionId,
  background,
}: {
  userId: string;
  connectionId: string;
  /** A sync nobody asked for, which gives way to one that started since. */
  background?: { claimedAt: Date; listTimeoutMs: number };
}) {
  const connection = yield* query((db) =>
    db.calendarConnection.findFirst({
      where: { id: connectionId, userId },
    }),
  );

  if (!connection) {
    return yield* new CalendarConnectionNotFoundError();
  }

  const credential = yield* fromPrisma(() =>
    loadCredential(connection.credentialId),
  );

  if (!credential) {
    return yield* new CalendarConnectionNotFoundError();
  }

  const calendarProvider = yield* CalendarProvider;
  const listCalendars = calendarProvider
    .connect({ provider: connection.provider, credential })
    .pipe(Effect.flatMap((service) => service.listCalendars()));
  const calendars = yield* !background
    ? listCalendars
    : listCalendars.pipe(
        Effect.timeoutOrElse({
          duration: background.listTimeoutMs,
          orElse: () => {
            const cause = new Error("Listing calendars timed out");
            return Effect.fail(
              new CalendarProviderError({
                reason: "unreachable",
                details: { err: cause },
                cause,
              }),
            );
          },
        }),
      );

  const now = new Date(yield* Clock.currentTimeMillis);

  return yield* transaction(
    Effect.gen(function* () {
      if (background) {
        // The user may have refreshed the list while the provider answered, and
        // this older one would undo that. The update locks the connection, so
        // a refresh can't start until the list is saved.
        const { count } = yield* txQuery((tx) =>
          tx.calendarConnection.updateMany({
            where: {
              id: connection.id,
              lastSyncStartedAt: background.claimedAt,
            },
            data: { lastSyncStartedAt: background.claimedAt },
          }),
        );
        if (count === 0) {
          return false;
        }
      }

      // Get current calendar IDs from the provider response
      const providerCalendarIds = calendars.map((cal) => cal.id);

      // Mark any calendars not in the response as deleted
      // (This handles calendars deleted at the provider that aren't returned even with showDeleted=true)
      const deletedCalendars = yield* txQuery((tx) =>
        tx.providerCalendar.findMany({
          where: {
            calendarConnectionId: connection.id,
            providerCalendarId: {
              notIn: providerCalendarIds,
            },
            isDeleted: false,
          },
          select: { id: true },
        }),
      );

      if (deletedCalendars.length > 0) {
        const deletedCalendarIds = deletedCalendars.map((cal) => cal.id);

        yield* txQuery((tx) =>
          tx.providerCalendar.updateMany({
            where: { id: { in: deletedCalendarIds } },
            data: { isDeleted: true, lastSyncedAt: now },
          }),
        );
      }

      // Upsert calendars from the provider response
      for (const calendar of calendars) {
        yield* txQuery((tx) =>
          tx.providerCalendar.upsert({
            where: {
              connection_calendar_unique: {
                calendarConnectionId: connection.id,
                providerCalendarId: calendar.id,
              },
            },
            create: {
              calendarConnectionId: connection.id,
              providerCalendarId: calendar.id,
              name: calendar.name,
              timeZone: calendar.timeZone,
              isPrimary: calendar.isPrimary,
              isSelected: calendar.isSelected,
              isDeleted: calendar.isDeleted ?? false,
              isWritable: calendar.isWritable,
              providerData: calendar._rawData,
            },
            update: {
              // Only update provider-controlled fields, preserve user customizations
              name: calendar.name,
              timeZone: calendar.timeZone,
              isPrimary: calendar.isPrimary,
              isDeleted: calendar.isDeleted ?? false,
              isWritable: calendar.isWritable,
              lastSyncedAt: now,
              providerData: calendar._rawData,
            },
          }),
        );
      }

      // Clear a default calendar that events can no longer be created in. This
      // comes after the calendar writes, so users are always locked after
      // calendars, as in setDefaultCalendar.
      yield* txQuery((tx) =>
        tx.user.updateMany({
          where: {
            defaultDestinationCalendar: {
              calendarConnectionId: connection.id,
              OR: [{ isWritable: false }, { isDeleted: true }],
            },
          },
          data: { defaultDestinationCalendarId: null },
        }),
      );
      return true;
    }),
  );
});

/** Syncs the calendar list of one connection now, because the user asked. */
export const syncCalendars = Effect.fn("calendars.syncCalendars")(
  function* ({
    userId,
    connectionId,
  }: {
    userId: string;
    connectionId: string;
  }) {
    const now = new Date(yield* Clock.currentTimeMillis);
    yield* query((db) =>
      db.calendarConnection.updateMany({
        where: { id: connectionId, userId },
        data: { lastSyncStartedAt: now },
      }),
    );
    yield* syncCalendarList({ userId, connectionId });
  },
  // A provider failure is not an outcome any caller branches on: it reaches
  // the caller's error handler as the provider's own error, as it did before.
  Effect.catchTag("CalendarProviderError", (error) => Effect.die(error.cause)),
);

/**
 * Syncs the calendar lists nobody asked to sync: of the given connections, or
 * all the user has, those whose last sync started longer than `maxAgeMs` ago.
 * One that fails is logged and keeps its list. Returns how many were synced.
 */
export const syncStaleCalendars = Effect.fn("calendars.syncStaleCalendars")(
  function* ({
    userId,
    connectionIds,
    maxAgeMs,
  }: {
    userId: string;
    connectionIds?: string[];
    maxAgeMs: number;
  }) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const isStale = {
      OR: [
        { lastSyncStartedAt: null },
        { lastSyncStartedAt: { lt: new Date(now.getTime() - maxAgeMs) } },
      ],
    };
    const connections = yield* query((db) =>
      db.calendarConnection.findMany({
        where: {
          userId,
          ...(connectionIds ? { id: { in: connectionIds } } : {}),
          ...isStale,
        },
        select: {
          id: true,
          provider: true,
          credential: { select: { scopes: true } },
        },
      }),
    );

    const results = yield* Effect.forEach(
      connections.filter((connection) => !needsReconnect(connection)),
      ({ id, provider }) =>
        Effect.gen(function* () {
          // Claimed first, so requests at the same time sync it once, and a
          // provider that doesn't answer isn't asked again right away.
          const { count } = yield* query((db) =>
            db.calendarConnection.updateMany({
              where: { id, ...isStale },
              data: { lastSyncStartedAt: now },
            }),
          );
          if (count === 0) {
            return false;
          }
          return yield* syncCalendarList({
            userId,
            connectionId: id,
            background: {
              claimedAt: now,
              listTimeoutMs: CALENDAR_BACKGROUND_SYNC_TIMEOUT_MS,
            },
          });
        }).pipe(
          Effect.catchTags({
            // Disconnected since.
            CalendarConnectionNotFoundError: () => Effect.succeed(false),
            CalendarProviderError: ({ reason, details }) =>
              Effect.sync(() => {
                logger.warn(
                  { ...details, userId, provider, reason },
                  "Calendar list sync failed",
                );
                return false;
              }),
          }),
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              logger.error(
                { err: Cause.squash(cause), userId, provider },
                "Calendar list sync failed",
              );
              return false;
            }),
          ),
        ),
      { concurrency: "unbounded" },
    );
    return { synced: results.filter(Boolean).length };
  },
);

/**
 * Syncs connections with a calendar the provider refused to use, once the
 * response is out. One that is gone is then dropped, instead of failing again
 * next time. Needs a request scope for `after`.
 */
export const scheduleCalendarErrorSync = Effect.fn(
  "calendars.scheduleCalendarErrorSync",
)(function* ({
  userId,
  connectionIds,
}: {
  userId: string;
  connectionIds: string[];
}) {
  yield* Effect.sync(() =>
    after(() =>
      runEffect(
        syncStaleCalendars({
          userId,
          connectionIds,
          maxAgeMs: CALENDAR_ERROR_SYNC_INTERVAL_MS,
        }).pipe(Effect.provide(CalendarProvider.layer)),
      ),
    ),
  );
});

/**
 * Makes the account's primary calendar the default for a user who has none,
 * so events are created as soon as an account is connected. A choice the user
 * made is kept.
 */
export const setInitialDefaultCalendar = Effect.fn(
  "calendars.setInitialDefaultCalendar",
)(function* ({
  userId,
  connectionId,
}: {
  userId: string;
  connectionId: string;
}) {
  const calendars = yield* query((db) =>
    db.providerCalendar.findMany({
      where: {
        calendarConnectionId: connectionId,
        calendarConnection: { userId },
        isPrimary: true,
        isDeleted: false,
      },
      select: { id: true, isWritable: true, providerData: true },
    }),
  );
  const calendar = calendars.find(isOwnedCalendar);
  if (!calendar) {
    return;
  }
  yield* transaction(
    Effect.gen(function* () {
      // Locked and read again as in setDefaultCalendar, so a sync that finds
      // the calendar gone can't clear the default before it is set.
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM provider_calendars WHERE id = ${calendar.id} FOR UPDATE`,
      );
      const current = yield* txQuery((tx) =>
        tx.providerCalendar.findFirst({
          where: { id: calendar.id, isDeleted: false },
          select: { isWritable: true, providerData: true },
        }),
      );
      if (!current || !isOwnedCalendar(current)) {
        return;
      }
      yield* txQuery((tx) =>
        tx.user.updateMany({
          where: { id: userId, defaultDestinationCalendarId: null },
          data: { defaultDestinationCalendarId: calendar.id },
        }),
      );
    }),
  );
});

export const setCalendarSelection = Effect.fn("calendars.setCalendarSelection")(
  function* (params: {
    userId: string;
    calendarId: string;
    isSelected: boolean;
  }) {
    const { userId, calendarId, isSelected } = params;

    const calendar = yield* query((db) =>
      db.providerCalendar.findFirst({
        where: { id: calendarId, calendarConnection: { userId } },
      }),
    );

    if (!calendar) {
      return yield* new CalendarNotFoundError();
    }

    yield* query((db) =>
      db.providerCalendar.update({
        where: { id: calendarId },
        data: {
          isSelected,
        },
      }),
    );
  },
);

export const setDefaultCalendar = Effect.fn("calendars.setDefaultCalendar")(
  function* ({
    userId,
    calendarId,
  }: {
    userId: string;
    calendarId: string | null;
  }) {
    if (calendarId === null) {
      yield* query((db) =>
        db.user.update({
          where: { id: userId },
          data: { defaultDestinationCalendarId: null },
        }),
      );

      return;
    }

    yield* transaction(
      Effect.gen(function* () {
        // A sync can find that the user no longer owns the calendar. The lock
        // makes it wait, so it clears this choice instead of missing it.
        yield* txQuery(
          (tx) =>
            tx.$queryRaw`SELECT id FROM provider_calendars WHERE id = ${calendarId} FOR UPDATE`,
        );

        const calendar = yield* txQuery((tx) =>
          tx.providerCalendar.findFirst({
            where: { id: calendarId, calendarConnection: { userId } },
            select: {
              isWritable: true,
              isDeleted: true,
              providerData: true,
            },
          }),
        );

        if (!calendar) {
          return yield* new CalendarNotFoundError();
        }

        if (calendar.isDeleted || !isOwnedCalendar(calendar)) {
          return yield* new CalendarNotOwnedError();
        }

        yield* txQuery((tx) =>
          tx.user.update({
            where: { id: userId },
            data: { defaultDestinationCalendarId: calendarId },
          }),
        );
      }),
    );
  },
);
