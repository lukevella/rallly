import type { CalendarProviderId } from "./types";

const calendarProviderIds: CalendarProviderId[] = ["google", "outlook"];

const listedCalendarProviders = (process.env.CALENDAR_PROVIDERS ?? "")
  .split(",")
  .map((entry) => entry.trim().toLowerCase());

// The providers the operator turned on (`CALENDAR_PROVIDERS=google,outlook`).
// env.ts rejects unknown ids at boot.
export const enabledCalendarProviders = calendarProviderIds.filter((id) =>
  listedCalendarProviders.includes(id),
);

// Providers whose OAuth app is configured. Both apps are shared with sign in
// and conferencing, so having one never turns on its calendar: the app also
// needs the calendar scopes and a redirect URI.
const isProviderConfigured: Record<CalendarProviderId, boolean> = {
  google: Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  ),
  outlook: Boolean(
    process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
  ),
};

/** The providers users can connect: turned on, with an OAuth app. */
export const availableCalendarProviders = enabledCalendarProviders.filter(
  (id) => isProviderConfigured[id],
);

export const isCalendarsEnabled = availableCalendarProviders.length > 0;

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
