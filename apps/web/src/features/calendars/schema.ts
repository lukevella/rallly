import * as z from "zod";

export const disconnectCalendarSchema = z.object({ id: z.string() });

export const syncCalendarSchema = z.object({ id: z.string() });

export const setDefaultCalendarSchema = z.object({
  calendarId: z.string().nullable(),
});

export const setCalendarSelectionSchema = z.object({
  calendarId: z.string(),
  isSelected: z.boolean(),
});
