export const isCalendarsEnabled = process.env.CALENDARS_ENABLED === "true";

export const isCalendarEventsEnabled =
  isCalendarsEnabled && process.env.CALENDAR_EVENTS_ENABLED === "true";

/**
 * Stands for the poll owner's default calendar where a calendar id goes. A
 * member who may not see the owner's calendars asks for it by this name.
 */
export const OWNER_DEFAULT_CALENDAR = "owner-default";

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
