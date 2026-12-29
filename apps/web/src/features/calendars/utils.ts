import {
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
} from "./constants";
import type { CalendarAccount } from "./types";

/**
 * Which calendar features a user has: those that are on for everyone, or all
 * of them for a test user. Without a user, only what is on for everyone.
 */
export function resolveCalendarAccess({
  email,
  testUserEmails,
  isCalendarsEnabled,
  isCalendarEventsEnabled,
}: {
  email: string | undefined;
  testUserEmails: string[];
  isCalendarsEnabled: boolean;
  isCalendarEventsEnabled: boolean;
}) {
  const isTestUser =
    email !== undefined && testUserEmails.includes(email.toLowerCase());
  return {
    calendars: isCalendarsEnabled || isTestUser,
    calendarEvents: isCalendarEventsEnabled || isTestUser,
  };
}

// Google lets the user leave single permissions unticked and still completes
// the sign in, and a credential shared with Google Meet can be replaced by a
// grant without the calendar permissions.
export function canReadGoogleCalendars(grantedScopes: string[]) {
  return GOOGLE_CALENDAR_SCOPES.every((scope) => grantedScopes.includes(scope));
}

export function canCreateCalendarEvents({
  provider,
  scopes,
}: {
  provider: string;
  scopes: string[];
}) {
  return provider === "google" && scopes.includes(GOOGLE_CALENDAR_EVENTS_SCOPE);
}

export function needsReconnect({
  provider,
  credential,
}: {
  provider: string;
  credential: { scopes: string[] };
}) {
  return provider === "google" && !canReadGoogleCalendars(credential.scopes);
}

// `isWritable` alone is not enough: rows saved before it meant ownership also
// have it set for calendars that were shared with write access, until a sync
// corrects them. The role Google reported is stored with every row.
export function isOwnedCalendar({
  isWritable,
  providerData,
}: {
  isWritable: boolean;
  providerData: unknown;
}) {
  return (
    isWritable &&
    typeof providerData === "object" &&
    providerData !== null &&
    "accessRole" in providerData &&
    providerData.accessRole === "owner"
  );
}

/** The color the user knows the calendar by, from the row Google returned. */
export function getCalendarColor(providerData: unknown) {
  return typeof providerData === "object" &&
    providerData !== null &&
    "backgroundColor" in providerData &&
    typeof providerData.backgroundColor === "string" &&
    /^#[0-9a-f]{6}$/i.test(providerData.backgroundColor)
    ? providerData.backgroundColor
    : null;
}

/** Events can only be created in calendars the user owns. */
export function getOwnedCalendarAccounts(
  connections: {
    id: string;
    email: string;
    providerCalendars: {
      id: string;
      name: string;
      color: string | null;
      isOwned: boolean;
    }[];
  }[],
): CalendarAccount[] {
  return connections
    .map(({ id, email, providerCalendars }) => ({
      id,
      email,
      calendars: providerCalendars
        .filter((calendar) => calendar.isOwned)
        .map(({ id, name, color }) => ({ id, name, color })),
    }))
    .filter((account) => account.calendars.length > 0);
}

export function hasCalendar(
  accounts: CalendarAccount[],
  calendarId: string | null,
) {
  return accounts.some((account) =>
    account.calendars.some((calendar) => calendar.id === calendarId),
  );
}

/** Whether Rallly may create a user's event in a calendar, which must be theirs. */
export function canCreateEventsIn({
  calendar,
  userId,
}: {
  calendar: {
    isDeleted: boolean;
    isWritable: boolean;
    providerData: unknown;
    calendarConnection: {
      userId: string;
      provider: string;
      credential: { scopes: string[] };
    };
  };
  userId: string;
}) {
  const { credential, ...connection } = calendar.calendarConnection;
  return (
    !calendar.isDeleted &&
    isOwnedCalendar(calendar) &&
    connection.userId === userId &&
    canCreateCalendarEvents({
      provider: connection.provider,
      scopes: credential.scopes,
    })
  );
}
