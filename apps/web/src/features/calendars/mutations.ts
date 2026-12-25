import "server-only";

import { Clock, Data, Effect } from "effect";
import { loadCredential } from "@/features/credentials/data";
import {
  batch,
  fromPrisma,
  query,
  transaction,
  txQuery,
} from "@/lib/effect/db";
import type { UserInfo } from "@/lib/oauth/types";
import { createCalendarService } from "./service";
import { needsReconnect } from "./utils";

/** A calendar provider call rejected; `cause` is the provider's error. */
class CalendarProviderError extends Data.TaggedError("CalendarProviderError")<{
  cause: unknown;
}> {}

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
    return {
      success: false,
      error: "Calendar connection not found" as const,
    };
  }

  // A Google credential can also back a Google Meet connection on the same
  // account, so the credential goes only once nothing references it.
  const [deleted] = yield* batch((db) => [
    db.calendarConnection.delete({ where: { id: connection.id } }),
    db.credential.deleteMany({
      where: {
        id: connection.credentialId,
        calendarConnections: { none: {} },
        conferencingConnections: { none: {} },
      },
    }),
  ]);

  return deleted;
});

/**
 * Syncs calendars from the provider, including detection of deleted calendars.
 * When a calendar is deleted on Google, it will be marked as deleted in our database.
 */
export const syncCalendars = Effect.fn("calendars.syncCalendars")(
  function* ({
    userId,
    connectionId,
  }: {
    userId: string;
    connectionId: string;
  }) {
    const connection = yield* query((db) =>
      db.calendarConnection.findFirst({
        where: { id: connectionId, userId },
      }),
    );

    if (!connection) {
      return {
        success: false,
        error: "Calendar connection not found" as const,
      };
    }

    const credential = yield* fromPrisma(() =>
      loadCredential(connection.credentialId),
    );

    if (!credential) {
      return {
        success: false,
        error: "Credential not found" as const,
      };
    }

    const calendars = yield* Effect.tryPromise({
      try: async () => {
        const calendarService = await createCalendarService({
          provider: connection.provider,
          credentials: credential.secret,
        });
        return await calendarService.listCalendars();
      },
      catch: (cause) => new CalendarProviderError({ cause }),
    });

    const now = new Date(yield* Clock.currentTimeMillis);

    yield* transaction(
      Effect.gen(function* () {
        // Get current calendar IDs from the provider response
        const providerCalendarIds = calendars.map((cal) => cal.id);

        // Mark any calendars not in the response as deleted
        // (This handles calendars deleted from Google that aren't returned even with showDeleted=true)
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
      }),
    );

    return { success: true };
  },
  // A provider failure is not an outcome any caller branches on: it reaches
  // the caller's error handler as the provider's own error, as it did before.
  Effect.catchTag("CalendarProviderError", (error) => Effect.die(error.cause)),
);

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
      return { success: false, error: "Calendar not found" as const };
    }

    yield* query((db) =>
      db.providerCalendar.update({
        where: { id: calendarId },
        data: {
          isSelected,
        },
      }),
    );

    return { success: true };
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

      return { success: true };
    }

    return yield* transaction(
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
              calendarConnection: {
                select: {
                  provider: true,
                  credential: { select: { scopes: true } },
                },
              },
            },
          }),
        );

        if (!calendar) {
          return { success: false, error: "Calendar not found" as const };
        }

        // Until an account is reconnected, its calendars may still be marked
        // writable because they were shared with write access.
        if (
          !calendar.isWritable ||
          calendar.isDeleted ||
          needsReconnect(calendar.calendarConnection)
        ) {
          return { success: false, error: "Calendar is not writable" as const };
        }

        yield* txQuery((tx) =>
          tx.user.update({
            where: { id: userId },
            data: { defaultDestinationCalendarId: calendarId },
          }),
        );

        return { success: true };
      }),
    );
  },
);
