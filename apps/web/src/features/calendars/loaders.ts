import "server-only";

import { cache } from "react";
import { loadUser } from "@/features/user/loaders";
import { getCalendarAccess, getCalendars, getDefaultCalendar } from "./data";
import { getOwnedCalendarAccounts, hasCalendar } from "./utils";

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

/** The user's calendars Rallly may create events in, and their default one. */
export const loadEventCalendars = cache(async () => {
  const { calendarEvents } = await loadCalendarAccess();
  if (!calendarEvents) {
    return { accounts: [], defaultCalendarId: null };
  }
  const [connections, savedCalendarId] = await Promise.all([
    loadCalendarConnections(),
    loadDefaultCalendarId(),
  ]);
  const accounts = getOwnedCalendarAccounts(
    connections.filter(
      ({ provider, needsEventAccess }) =>
        provider === "google" && !needsEventAccess,
    ),
  );
  return {
    accounts,
    defaultCalendarId: hasCalendar(accounts, savedCalendarId)
      ? savedCalendarId
      : null,
  };
});
