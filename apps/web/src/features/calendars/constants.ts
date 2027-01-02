export const isCalendarsEnabled = process.env.CALENDARS_ENABLED === "true";

// Apart from `isCalendarsEnabled`, because the Microsoft app also needs a
// redirect URI for this, which having the app for sign in or Teams doesn't
// tell.
export const isOutlookCalendarEnabled =
  isCalendarsEnabled &&
  process.env.OUTLOOK_CALENDAR_ENABLED === "true" &&
  Boolean(
    process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
  );

// Both are non-sensitive, so connecting needs no Google verification. Neither
// gives access to event details.
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.freebusy",
];

// Sensitive, so the Google app needs verification unless it is internal to a
// Workspace. It covers the calendars the user owns, not those shared with them.
export const GOOGLE_CALENDAR_EVENTS_SCOPE =
  "https://www.googleapis.com/auth/calendar.events.owned";

// `offline_access` is what makes Microsoft issue a refresh token.
// `Calendars.ReadWrite` is the narrowest permission that creates events.
export const OUTLOOK_CALENDAR_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "Calendars.ReadWrite",
];

/** How old a calendar list may be before opening the settings page syncs it. */
export const CALENDAR_LIST_MAX_AGE_MS = 5 * 60_000;

/**
 * How long after a sync a calendar that can't be used may start another one.
 * It can keep failing for a reason a sync doesn't fix.
 */
export const CALENDAR_ERROR_SYNC_INTERVAL_MS = 60 * 60_000;

/**
 * The longest a sync nobody asked for waits for the provider. On the settings
 * page, the user's own changes wait behind it.
 */
export const CALENDAR_BACKGROUND_SYNC_TIMEOUT_MS = 10_000;
