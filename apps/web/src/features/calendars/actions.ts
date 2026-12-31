"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";

import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { authActionClient } from "@/lib/safe-action/server";
import { CALENDAR_LIST_MAX_AGE_MS } from "./constants";
import {
  disconnectCalendarConnection,
  setCalendarSelection,
  setDefaultCalendar,
  syncCalendars,
  syncStaleCalendars,
} from "./mutations";
import {
  disconnectCalendarSchema,
  setCalendarSelectionSchema,
  setDefaultCalendarSchema,
  syncCalendarSchema,
} from "./schema";
import { CalendarProvider } from "./service";

// The page only offers what the user has, so a refused target means the page is
// out of date. The safe-action error handler refreshes it on NOT_FOUND.
const targetErrorHandlers = {
  CalendarConnectionNotFoundError: () =>
    Effect.fail(
      new AppError({
        code: "NOT_FOUND",
        message: "Calendar connection not found",
      }),
    ),
  CalendarNotFoundError: () =>
    Effect.fail(
      new AppError({ code: "NOT_FOUND", message: "Calendar not found" }),
    ),
  CalendarNotOwnedError: () =>
    Effect.fail(
      new AppError({
        code: "NOT_FOUND",
        message: "Calendar can't be used for events",
      }),
    ),
};

export const disconnectCalendarAction = authActionClient
  .metadata({ actionName: "disconnect_calendar" })
  .inputSchema(disconnectCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    await runEffect(
      disconnectCalendarConnection(ctx.user.id, parsedInput.id).pipe(
        Effect.catchTag(
          "CalendarConnectionNotFoundError",
          targetErrorHandlers.CalendarConnectionNotFoundError,
        ),
      ),
    );

    refresh();
  });

export const syncCalendarAction = authActionClient
  .metadata({ actionName: "sync_calendar" })
  .inputSchema(syncCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    await runEffect(
      syncCalendars({ userId: ctx.user.id, connectionId: parsedInput.id }).pipe(
        Effect.provide(CalendarProvider.layer),
        Effect.catchTag(
          "CalendarConnectionNotFoundError",
          targetErrorHandlers.CalendarConnectionNotFoundError,
        ),
      ),
    );

    refresh();
  });

/** Runs by itself when the calendar settings open. */
export const syncStaleCalendarsAction = authActionClient
  .metadata({ actionName: "sync_stale_calendars" })
  .action(async ({ ctx }) => {
    const { synced } = await runEffect(
      syncStaleCalendars({
        userId: ctx.user.id,
        maxAgeMs: CALENDAR_LIST_MAX_AGE_MS,
      }).pipe(Effect.provide(CalendarProvider.layer)),
    );

    if (synced > 0) {
      refresh();
    }
  });

export const setDefaultCalendarAction = authActionClient
  .metadata({ actionName: "set_default_calendar" })
  .inputSchema(setDefaultCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    await runEffect(
      setDefaultCalendar({
        userId: ctx.user.id,
        calendarId: parsedInput.calendarId,
      }).pipe(
        Effect.catchTags({
          CalendarNotFoundError: targetErrorHandlers.CalendarNotFoundError,
          CalendarNotOwnedError: targetErrorHandlers.CalendarNotOwnedError,
        }),
      ),
    );

    refresh();
  });

export const setCalendarSelectionAction = authActionClient
  .metadata({ actionName: "set_calendar_selection" })
  .inputSchema(setCalendarSelectionSchema)
  .action(async ({ ctx, parsedInput }) => {
    await runEffect(
      setCalendarSelection({
        userId: ctx.user.id,
        calendarId: parsedInput.calendarId,
        isSelected: parsedInput.isSelected,
      }).pipe(
        Effect.catchTag(
          "CalendarNotFoundError",
          targetErrorHandlers.CalendarNotFoundError,
        ),
      ),
    );

    refresh();
  });
