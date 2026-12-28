import "server-only";

import { cache } from "react";
import { loadUser } from "@/features/user/loaders";
import { getCalendarAccess, getCalendars, getDefaultCalendar } from "./data";

export const loadCalendarAccess = cache(async () => {
  const user = await loadUser();
  return getCalendarAccess(user.email);
});

export const loadCalendarConnections = cache(async () => {
  const user = await loadUser();
  return getCalendars({ userId: user.id, email: user.email });
});

export const loadDefaultCalendarId = cache(async () => {
  const user = await loadUser();
  const result = await getDefaultCalendar(user.id);
  return result?.defaultDestinationCalendarId ?? null;
});
