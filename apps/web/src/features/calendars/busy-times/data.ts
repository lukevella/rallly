import "server-only";

import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { getCalendarAccess } from "@/features/calendars/data";
import {
  describeGoogleError,
  getGoogleRequestFailure,
} from "@/features/calendars/google/utils";
import { CalendarProvider } from "@/features/calendars/service";
import { needsReconnect } from "@/features/calendars/utils";
import type { CredentialsInfo } from "@/features/credentials/data";
import { loadCredential } from "@/features/credentials/data";
import { runEffect } from "@/lib/effect/run";
import { mergeBusyTimes } from "./utils";

const logger = createLogger("calendars/busy-times");

/**
 * When the user is busy between two instants, from the calendars they check
 * for conflicts. An account that can't be read is left out, so one broken
 * connection doesn't hide the others.
 */
export async function getBusyTimes({
  userId,
  email,
  start,
  end,
}: {
  userId: string;
  email: string;
  start: Date;
  end: Date;
}) {
  if (!getCalendarAccess(email).calendars) {
    return [];
  }

  const selected = { isSelected: true, isDeleted: false };
  const connections = await prisma.calendarConnection.findMany({
    where: { userId, providerCalendars: { some: selected } },
    select: {
      provider: true,
      credentialId: true,
      credential: { select: { scopes: true } },
      providerCalendars: {
        where: selected,
        select: { providerCalendarId: true },
      },
    },
  });

  const busyTimes = await Promise.all(
    connections
      .filter((connection) => !needsReconnect(connection))
      .map(async ({ provider, credentialId, providerCalendars }) => {
        const logFailure = (error: unknown) => {
          const reason = getGoogleRequestFailure(error);
          // A grant the user withdrew is their choice, not a fault.
          logger[reason === "access_revoked" ? "warn" : "error"](
            { ...describeGoogleError(error), userId, provider, reason },
            "Busy times request failed",
          );
        };
        try {
          const credential = await loadCredential(credentialId);
          if (!credential) {
            return [];
          }
          const service = await connectCalendar({ provider, credential });
          const result = await service.listBusyTimes({
            calendarIds: providerCalendars.map(
              ({ providerCalendarId }) => providerCalendarId,
            ),
            start,
            end,
          });
          result.requestErrors.forEach(logFailure);
          if (result.calendarErrorReasons.length > 0) {
            // Often a calendar that is no longer shared with the user.
            logger.warn(
              { userId, provider, reasons: result.calendarErrorReasons },
              "Busy times missing for some calendars",
            );
          }
          return result.busyTimes;
        } catch (error) {
          logFailure(error);
          return [];
        }
      }),
  );

  return mergeBusyTimes(busyTimes.flat());
}

/** Rejects with the provider's own error, which the log is read from. */
function connectCalendar(params: {
  provider: string;
  credential: CredentialsInfo;
}) {
  return runEffect(
    Effect.gen(function* () {
      const calendarProvider = yield* CalendarProvider;
      return yield* calendarProvider.connect(params);
    }).pipe(
      Effect.catchTag("CalendarProviderError", (error) =>
        Effect.die(error.cause),
      ),
      Effect.provide(CalendarProvider.layer),
    ),
  );
}
