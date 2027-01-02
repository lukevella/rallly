import "server-only";

import { cache } from "react";
import { loadUser } from "@/features/user/loaders";
import { isCalendarsEnabled } from "./constants";
import { getCalendars, getDefaultCalendar } from "./data";
import { getOwnedCalendarAccounts, hasCalendar } from "./utils";

export const loadCalendarConnections = cache(async () => {
  const user = await loadUser();
  return getCalendars({ userId: user.id });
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
  if (!isCalendarsEnabled) {
    return { accounts: [], defaultCalendarId: null };
  }
  const [connections, savedCalendarId] = await Promise.all([
    loadCalendarConnections(),
    loadDefaultCalendarId(),
  ]);
  const accounts = getOwnedCalendarAccounts(
    connections.filter(({ canCreateEvents }) => canCreateEvents),
  );
  return {
    accounts,
    defaultCalendarId: hasCalendar(accounts, savedCalendarId)
      ? savedCalendarId
      : null,
  };
});
