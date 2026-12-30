import "server-only";

import { cache } from "react";
import { loadUser } from "@/features/user/loaders";
import { getSession } from "@/lib/auth";
import { getCalendarAccess, getCalendars, getDefaultCalendar } from "./data";
import { getOwnedCalendarAccounts, hasCalendar } from "./utils";

export const loadCalendarAccess = cache(async () => {
  const user = await loadUser();
  return getCalendarAccess(user.email);
});

/** For pages open to guests, who have no calendars and get null. */
export const loadOptionalCalendarAccess = cache(async () => {
  const session = await getSession();
  return session?.user && !session.user.isGuest
    ? getCalendarAccess(session.user.email)
    : null;
});

export const loadCalendarConnections = cache(async () => {
  const user = await loadUser();
  return getCalendars({ userId: user.id, email: user.email });
});

/** Whether the user has chosen any calendar to check for conflicts. */
export const loadChecksConflicts = cache(async () => {
  const connections = await loadCalendarConnections();
  return connections.some(({ providerCalendars }) =>
    providerCalendars.some(({ isSelected }) => isSelected),
  );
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
