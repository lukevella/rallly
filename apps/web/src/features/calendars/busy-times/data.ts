import "server-only";

import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { getCalendarAccess } from "@/features/calendars/data";
import {
  CalendarProvider,
  readCalendarError,
} from "@/features/calendars/service";
import type { BusyTime, BusyTimesProblem } from "@/features/calendars/types";
import { needsReconnect } from "@/features/calendars/utils";
import type { CredentialsInfo } from "@/features/credentials/data";
import { loadCredential } from "@/features/credentials/data";
import { runEffect } from "@/lib/effect/run";
import { mergeBusyTimes } from "./utils";

const logger = createLogger("calendars/busy-times");

/**
 * When the user is busy between two instants, from the calendars they check
 * for conflicts. An account that can't be read is left out, so one broken
 * connection doesn't hide the others. `problem` says that it was, as the user
 * would otherwise look free.
 */
export async function getBusyTimes({
  userId,
  email,
  start,
  end,
  timeZone,
}: {
  userId: string;
  email: string;
  start: Date;
  end: Date;
  /** Where the user is, as an all-day event lasts their whole day. */
  timeZone: string;
}): Promise<{ busyTimes: BusyTime[]; problem: BusyTimesProblem | null }> {
  if (!getCalendarAccess(email).calendars) {
    return { busyTimes: [], problem: null };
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

  const problems = new Set<BusyTimesProblem>();
  const busyTimes = await Promise.all(
    connections
      .filter((connection) => {
        if (needsReconnect(connection)) {
          problems.add("access_revoked");
          return false;
        }
        return true;
      })
      .map(async ({ provider, credentialId, providerCalendars }) => {
        const reportFailure = (error: unknown) => {
          const { reason, details } = readCalendarError({ provider, error });
          problems.add(
            reason === "access_revoked" ? "access_revoked" : "unavailable",
          );
          // A grant the user withdrew is their choice, not a fault.
          logger[reason === "access_revoked" ? "warn" : "error"](
            { ...details, userId, provider, reason },
            "Busy times request failed",
          );
        };
        try {
          const credential = await loadCredential(credentialId);
          if (!credential) {
            problems.add("access_revoked");
            return [];
          }
          const service = await connectCalendar({ provider, credential });
          const result = await service.listBusyTimes({
            calendarIds: providerCalendars.map(
              ({ providerCalendarId }) => providerCalendarId,
            ),
            start,
            end,
            timeZone,
          });
          result.requestErrors.forEach(reportFailure);
          if (result.calendarErrorReasons.length > 0) {
            problems.add("unavailable");
            // Often a calendar that is no longer shared with the user.
            logger.warn(
              { userId, provider, reasons: result.calendarErrorReasons },
              "Busy times missing for some calendars",
            );
          }
          return result.busyTimes;
        } catch (error) {
          reportFailure(error);
          return [];
        }
      }),
  );

  return {
    busyTimes: mergeBusyTimes(busyTimes.flat()),
    // The one the user can act on comes first.
    problem: problems.has("access_revoked")
      ? "access_revoked"
      : problems.has("unavailable")
        ? "unavailable"
        : null,
  };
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
