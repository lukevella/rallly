import "server-only";

import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { getCalendarAccess } from "@/features/calendars/data";
import { CalendarProvider } from "@/features/calendars/service";
import type {
  BusyCalendar,
  BusyTime,
  BusyTimesProblem,
  CalendarProviderError,
} from "@/features/calendars/types";
import {
  canReadCalendarEvents,
  getCalendarColor,
  isOwnedCalendar,
  needsReconnect,
} from "@/features/calendars/utils";
import { loadCredential } from "@/features/credentials/data";
import { fromPrisma } from "@/lib/effect/db";
import { runEffect } from "@/lib/effect/run";
import { mergeBusyTimes } from "./utils";

const logger = createLogger("calendars/busy-times");

/**
 * When the user is busy between two instants, from the calendars they check
 * for conflicts. An account that can't be read is left out, so one broken
 * connection doesn't hide the others. `problem` says that it was, as the user
 * would otherwise look free.
 *
 * With `withEvents`, a time from a calendar Rallly may read events in says what
 * the user is busy with. The permission to create events allows it, and covers
 * the calendars the user owns. `needsEventAccess` says that connecting an
 * account again would add to these. `unreadableConnectionIds` are the accounts
 * the provider answered for, but not for every calendar: one may be gone, which
 * a sync finds.
 */
export async function getBusyTimes({
  userId,
  email,
  start,
  end,
  timeZone,
  withEvents,
}: {
  userId: string;
  email: string;
  start: Date;
  end: Date;
  /** Where the user is, as an all-day event lasts their whole day. */
  timeZone: string;
  withEvents: boolean;
}): Promise<{
  busyTimes: BusyTime[];
  problem: BusyTimesProblem | null;
  needsEventAccess: boolean;
  unreadableConnectionIds: string[];
}> {
  const access = getCalendarAccess(email);
  if (!access.calendars) {
    return {
      busyTimes: [],
      problem: null,
      needsEventAccess: false,
      unreadableConnectionIds: [],
    };
  }
  const wantsEvents = withEvents && access.calendarEvents;

  const selected = { isSelected: true, isDeleted: false };
  const connections = await prisma.calendarConnection.findMany({
    where: { userId, providerCalendars: { some: selected } },
    select: {
      id: true,
      provider: true,
      credentialId: true,
      credential: { select: { scopes: true } },
      providerCalendars: {
        where: selected,
        select: {
          id: true,
          name: true,
          providerCalendarId: true,
          isWritable: true,
          providerData: true,
        },
      },
    },
  });

  const problems = new Set<BusyTimesProblem>();
  const unreadableConnectionIds: string[] = [];
  let needsEventAccess = false;
  const busyTimes = await Promise.all(
    connections
      .filter((connection) => {
        if (needsReconnect(connection)) {
          problems.add("access_revoked");
          return false;
        }
        return true;
      })
      .map(({ id, provider, credentialId, providerCalendars }) => {
        const reportFailure = ({
          reason,
          details,
        }: Pick<CalendarProviderError, "reason" | "details">) => {
          problems.add(
            reason === "access_revoked" ? "access_revoked" : "unavailable",
          );
          // A grant the user withdrew is their choice, not a fault.
          logger[reason === "access_revoked" ? "warn" : "error"](
            { ...details, userId, provider, reason },
            "Busy times request failed",
          );
        };
        const reportUnreachable = (err: unknown) =>
          reportFailure({ reason: "unreachable", details: { err } });

        const readAccount = Effect.gen(function* () {
          const credential = yield* fromPrisma(() =>
            loadCredential(credentialId),
          );
          if (!credential) {
            problems.add("access_revoked");
            return [];
          }
          const calendarProvider = yield* CalendarProvider;
          const service = yield* calendarProvider.connect({
            provider,
            credential,
          });

          const owned = wantsEvents
            ? providerCalendars.filter(isOwnedCalendar)
            : [];
          const canReadEvents = canReadCalendarEvents({
            provider,
            scopes: credential.scopes,
          });
          if (provider === "google" && owned.length > 0 && !canReadEvents) {
            needsEventAccess = true;
          }
          const readable = canReadEvents ? owned : [];
          const { events, failures } = yield* service.listBusyEvents({
            calendarIds: readable.map(
              (calendar) => calendar.providerCalendarId,
            ),
            start,
            end,
          });
          for (const { error } of failures) {
            // Not a problem yet: the busy times below stand in for the events.
            logger.warn(
              { ...error.details, userId, provider },
              "Busy events request failed",
            );
          }
          const failedIds = failures.map(({ calendarId }) => calendarId);
          const answeredIds = readable
            .map((calendar) => calendar.providerCalendarId)
            .filter((id) => !failedIds.includes(id));
          const result = yield* service.listBusyTimes({
            calendarIds: providerCalendars
              .map((calendar) => calendar.providerCalendarId)
              .filter((id) => !answeredIds.includes(id)),
            start,
            end,
            timeZone,
          });
          result.requestErrors.forEach(reportFailure);
          if (result.calendarErrorReasons.length > 0) {
            problems.add("unavailable");
            unreadableConnectionIds.push(id);
            // Often a calendar that is no longer shared with the user.
            logger.warn(
              { userId, provider, reasons: result.calendarErrorReasons },
              "Busy times missing for some calendars",
            );
          }
          const calendars = new Map(
            providerCalendars.map(
              ({ providerCalendarId, id, name, providerData }) => [
                providerCalendarId,
                { id, name, color: getCalendarColor(providerData) },
              ],
            ),
          );
          // A time is never dropped, or the user would look free.
          const getCalendar = (id: string): BusyCalendar =>
            calendars.get(id) ?? { id, name: id, color: null };
          return [
            ...result.busyTimes.map(
              ({ calendarId, ...time }): BusyTime => ({
                ...time,
                calendar: getCalendar(calendarId),
              }),
            ),
            ...events.map(
              ({ calendarId, title, dates, ...time }): BusyTime => ({
                ...time,
                calendar: getCalendar(calendarId),
                event: { title, dates },
              }),
            ),
          ];
        });

        const noTimes = (report: () => void) =>
          Effect.sync((): BusyTime[] => {
            report();
            return [];
          });
        return runEffect(
          readAccount.pipe(
            Effect.catchTags({
              CalendarProviderError: (error) =>
                noTimes(() => reportFailure(error)),
              DatabaseError: ({ cause }) =>
                noTimes(() => reportUnreachable(cause)),
            }),
            // Not even a bug in one account may hide the others.
            Effect.catchDefect((defect) =>
              noTimes(() => reportUnreachable(defect)),
            ),
            Effect.provide(CalendarProvider.layer),
          ),
        );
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
    needsEventAccess,
    unreadableConnectionIds,
  };
}
