export const isCalendarsEnabled = process.env.CALENDARS_ENABLED === "true";

export const isCalendarEventsEnabled =
  isCalendarsEnabled && process.env.CALENDAR_EVENTS_ENABLED === "true";

// Whether the OAuth app that connects a calendar is set up. Without it the
// connect link answers with an error.
export const isGoogleCalendarConfigured = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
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
