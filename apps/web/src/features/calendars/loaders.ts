import "server-only";

import { cache } from "react";
import { loadUser } from "@/features/user/loaders";
import { getCalendars, getDefaultCalendar } from "./data";

export const loadCalendarConnections = cache(async () => {
  const user = await loadUser();
  return getCalendars(user.id);
});

export const loadDefaultCalendarId = cache(async () => {
  const user = await loadUser();
  const result = await getDefaultCalendar(user.id);
  return result?.defaultDestinationCalendarId ?? null;
});
