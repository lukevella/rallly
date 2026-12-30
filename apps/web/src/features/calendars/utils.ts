import { hasMicrosoftScopes } from "@/features/credentials/microsoft/utils";
import {
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
  OUTLOOK_CALENDAR_SCOPES,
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
  isOutlookCalendarEnabled,
  isMicrosoftAppConfigured,
}: {
  email: string | undefined;
  testUserEmails: string[];
  isCalendarsEnabled: boolean;
  isCalendarEventsEnabled: boolean;
  isOutlookCalendarEnabled: boolean;
  isMicrosoftAppConfigured: boolean;
}) {
  const isTestUser =
    email !== undefined && testUserEmails.includes(email.toLowerCase());
  return {
    calendars: isCalendarsEnabled || isTestUser,
    calendarEvents: isCalendarEventsEnabled || isTestUser,
    outlookCalendar:
      isMicrosoftAppConfigured && (isOutlookCalendarEnabled || isTestUser),
  };
}

// Google lets the user leave single permissions unticked and still completes
// the sign in, and a credential shared with Google Meet can be replaced by a
// grant without the calendar permissions.
export function canReadGoogleCalendars(grantedScopes: string[]) {
  return GOOGLE_CALENDAR_SCOPES.every((scope) => grantedScopes.includes(scope));
}

export function canReadOutlookCalendars(grantedScopes: string[]) {
  return hasMicrosoftScopes(grantedScopes, OUTLOOK_CALENDAR_SCOPES);
}

export function canCreateCalendarEvents({
  provider,
  scopes,
}: {
  provider: string;
  scopes: string[];
}) {
  switch (provider) {
    case "google":
      return scopes.includes(GOOGLE_CALENDAR_EVENTS_SCOPE);
    case "microsoft":
      return canReadOutlookCalendars(scopes);
    default:
      return false;
  }
}

/** Whether Rallly reads what the user is busy with, not only when. */
export function canReadCalendarEvents({
  provider,
  scopes,
}: {
  provider: string;
  scopes: string[];
}) {
  return provider === "google" && canCreateCalendarEvents({ provider, scopes });
}

export function needsReconnect({
  provider,
  credential,
}: {
  provider: string;
  credential: { scopes: string[] };
}) {
  switch (provider) {
    case "google":
      return !canReadGoogleCalendars(credential.scopes);
    case "microsoft":
      return !canReadOutlookCalendars(credential.scopes);
    default:
      return false;
  }
}

// `isWritable` alone is not enough: rows saved before it meant ownership also
// have it set for calendars that were shared with write access, until a sync
// corrects them. The role Google reported is stored with every row. Outlook has
// no such older rows, and `canEdit` tells its rows from Google's.
export function isOwnedCalendar({
  isWritable,
  providerData,
}: {
  isWritable: boolean;
  providerData: unknown;
}) {
  if (
    !isWritable ||
    typeof providerData !== "object" ||
    providerData === null
  ) {
    return false;
  }
  return "accessRole" in providerData
    ? providerData.accessRole === "owner"
    : "canEdit" in providerData && providerData.canEdit === true;
}

/**
 * The color the user knows the calendar by, from the row the provider returned.
 * Outlook leaves it empty until the user picks one.
 */
export function getCalendarColor(providerData: unknown) {
  if (typeof providerData !== "object" || providerData === null) {
    return null;
  }
  const color =
    "backgroundColor" in providerData
      ? providerData.backgroundColor
      : "hexColor" in providerData
        ? providerData.hexColor
        : null;
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color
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
