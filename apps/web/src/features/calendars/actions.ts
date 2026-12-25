"use server";

import { refresh } from "next/cache";

import { runEffect } from "@/lib/effect/run";
import { authActionClient } from "@/lib/safe-action/server";
import {
  disconnectCalendarConnection,
  setCalendarSelection,
  setDefaultCalendar,
  syncCalendars,
} from "./mutations";
import {
  disconnectCalendarSchema,
  setCalendarSelectionSchema,
  setDefaultCalendarSchema,
  syncCalendarSchema,
} from "./schema";

// A refused write means the page is out of date, so every action refreshes it
// whatever the result.

export const disconnectCalendarAction = authActionClient
  .metadata({ actionName: "disconnect_calendar" })
  .inputSchema(disconnectCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    const result = await runEffect(
      disconnectCalendarConnection(ctx.user.id, parsedInput.id),
    );

    refresh();

    return result;
  });

export const syncCalendarAction = authActionClient
  .metadata({ actionName: "sync_calendar" })
  .inputSchema(syncCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    const result = await runEffect(
      syncCalendars({ userId: ctx.user.id, connectionId: parsedInput.id }),
    );

    refresh();

    return result;
  });

export const setDefaultCalendarAction = authActionClient
  .metadata({ actionName: "set_default_calendar" })
  .inputSchema(setDefaultCalendarSchema)
  .action(async ({ ctx, parsedInput }) => {
    const result = await runEffect(
      setDefaultCalendar({
        userId: ctx.user.id,
        calendarId: parsedInput.calendarId,
      }),
    );

    refresh();

    return result;
  });

export const setCalendarSelectionAction = authActionClient
  .metadata({ actionName: "set_calendar_selection" })
  .inputSchema(setCalendarSelectionSchema)
  .action(async ({ ctx, parsedInput }) => {
    const result = await runEffect(
      setCalendarSelection({
        userId: ctx.user.id,
        calendarId: parsedInput.calendarId,
        isSelected: parsedInput.isSelected,
      }),
    );

    refresh();

    return result;
  });
