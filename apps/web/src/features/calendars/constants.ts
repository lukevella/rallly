export const isCalendarsEnabled = process.env.CALENDARS_ENABLED === "true";

export const isCalendarEventsEnabled =
  isCalendarsEnabled && process.env.CALENDAR_EVENTS_ENABLED === "true";

// Apart from `isCalendarsEnabled`, so Google can open to everyone first. The
// Microsoft app also needs a redirect URI for this, which having the app for
// sign in or Teams doesn't tell.
export const isOutlookCalendarEnabled =
  isCalendarsEnabled && process.env.OUTLOOK_CALENDAR_ENABLED === "true";

export const isMicrosoftAppConfigured = Boolean(
  process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
);

// Internal accounts that get every calendar feature before it opens to
// everyone, to test it in production. Never customers. List only addresses that
// already have an account: whoever signs up with one gets access. Disconnect an
// account's calendars before removing it, as the settings page goes with it.
// Delete the list, and `getCalendarAccess` with it, once creating events is on
// for everyone.
export const calendarsTestUserEmails = (
  process.env.CALENDARS_TEST_USER_EMAILS ?? ""
)
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

// Both are non-sensitive, so connecting needs no Google verification. Neither
// gives access to event details.
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.freebusy",
];

// Sensitive, so it is only asked for where creating events is turned on. It
// covers the calendars the user owns, not those shared with them.
export const GOOGLE_CALENDAR_EVENTS_SCOPE =
  "https://www.googleapis.com/auth/calendar.events.owned";

// `offline_access` is what makes Microsoft issue a refresh token.
// `Calendars.ReadWrite` is also for creating events. It is asked for even where
// that is turned off: companies leave approving any calendar permission to an
// administrator, who would otherwise have to do it twice.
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
