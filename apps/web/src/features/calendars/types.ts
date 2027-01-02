import type { Effect } from "effect";
import { Data } from "effect";

/** How `CALENDAR_PROVIDERS` names a calendar provider. */
export type CalendarProviderId = "google" | "outlook";

/**
 * A calendar provider did not do what it was asked. `cause` is its own error,
 * which can hold guests' addresses or tokens: log `details` instead.
 */
export class CalendarProviderError extends Data.TaggedError(
  "CalendarProviderError",
)<{
  reason: CalendarRequestFailure;
  details: Record<string, unknown>;
  cause: unknown;
}> {}

export interface CalendarService {
  listCalendars: () => Effect.Effect<CalendarInfo[], CalendarProviderError>;
  /**
   * When any of the calendars is busy. The times can overlap. What could not
   * be read is reported next to the times that could.
   */
  listBusyTimes: (params: {
    calendarIds: string[];
    start: Date;
    end: Date;
    /** The user's, for a provider that gives an all-day event no zone. */
    timeZone: string;
  }) => Effect.Effect<BusyTimesResult>;
  /**
   * The events that make the user busy, from calendars they own. A calendar
   * that can't be read is reported, so its busy times can be asked for instead.
   */
  listBusyEvents: (params: {
    calendarIds: string[];
    start: Date;
    end: Date;
  }) => Effect.Effect<BusyEventsResult>;
  /**
   * Creates the event and has the provider invite its guests. Repeating a
   * call with the same event id returns the event the first one created.
   */
  createEvent: (params: {
    calendarId: string;
    event: CalendarEventInput;
  }) => Effect.Effect<{ url: string }, CalendarProviderError>;
  /**
   * Removes the event. One that is already gone counts as removed. Outlook tells
   * the guests whatever `notifyGuests` says.
   */
  removeEvent: (params: {
    calendarId: string;
    eventId: string;
    notifyGuests: boolean;
  }) => Effect.Effect<void, CalendarProviderError>;
}

export type BusyTime = {
  start: Date;
  /** Exclusive. */
  end: Date;
  /** The calendar that shows the user as busy. */
  calendar: BusyCalendar;
  /** What the user is busy with, where Rallly may read it. */
  event?: BusyEvent;
};

export type BusyCalendar = { id: string; name: string; color: string | null };

export type BusyEvent = {
  title: string | null;
  /**
   * The calendar dates (YYYY-MM-DD) an all-day event covers, `end` exclusive.
   * They are the same dates in every time zone.
   */
  dates: { start: string; end: string } | null;
};

export type BusyEventsResult = {
  events: (Pick<BusyTime, "start" | "end"> &
    BusyEvent & { calendarId: string })[];
  failures: { calendarId: string; error: CalendarProviderError }[];
};

export type BusyTimesResult = {
  busyTimes: (Pick<BusyTime, "start" | "end"> & { calendarId: string })[];
  /** The errors of the requests that failed. */
  requestErrors: CalendarProviderError[];
  /** Why the provider could not read some of the calendars. */
  calendarErrorReasons: string[];
};

/**
 * Why some of the user's calendars could not be checked:
 *
 * - `access_revoked`: only the user can fix it, by connecting again
 * - `unavailable`: anything else, which may pass
 */
export type BusyTimesProblem = "access_revoked" | "unavailable";

export type CalendarEventInput = {
  id: string;
  title: string;
  description: string | undefined;
  location: string | undefined;
  /** For an all-day event, UTC midnight of its first day. */
  start: Date;
  /** Exclusive. */
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  guests: { name: string; email: string }[];
  showGuestList: boolean;
};

/**
 * Why a provider did not do what it was asked:
 *
 * - `access_revoked`: only the user can fix it, by connecting again
 * - `refused`: the same request would be refused again
 * - `unreachable`: no usable answer, so the request may or may not have been
 *   carried out
 */
export type CalendarRequestFailure =
  | "access_revoked"
  | "refused"
  | "unreachable";

export type CalendarInfo = {
  id: string;
  name: string;
  timeZone?: string;
  isPrimary: boolean;
  isSelected: boolean;
  isDeleted: boolean;
  isWritable: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: any is used to store the raw data from the provider
  _rawData: any;
};

/** A connected account and the calendars in it that can be picked. */
export type CalendarAccount = {
  id: string;
  email: string;
  calendars: { id: string; name: string; color: string | null }[];
};
