export const isCalendarsEnabled = process.env.CALENDARS_ENABLED === "true";

export const isCalendarEventsEnabled =
  isCalendarsEnabled && process.env.CALENDAR_EVENTS_ENABLED === "true";

// Both are non-sensitive, so connecting needs no Google verification. Neither
// gives access to event details.
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.freebusy",
];
