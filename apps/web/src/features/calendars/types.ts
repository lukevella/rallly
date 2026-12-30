export interface CalendarService {
  listCalendars: () => Promise<CalendarInfo[]>;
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
  }) => Promise<BusyTimesResult>;
  /**
   * The events that make the user busy, from calendars they own. A calendar
   * that can't be read is reported, so its busy times can be asked for instead.
   */
  listBusyEvents: (params: {
    calendarIds: string[];
    start: Date;
    end: Date;
  }) => Promise<BusyEventsResult>;
  /**
   * Creates the event and has the provider invite its guests. Repeating a
   * call with the same event id returns the event the first one created.
   */
  createEvent: (params: {
    calendarId: string;
    event: CalendarEventInput;
  }) => Promise<{ url: string }>;
  /** Removes the event. One that is already gone counts as removed. */
  removeEvent: (params: {
    calendarId: string;
    eventId: string;
    notifyGuests: boolean;
  }) => Promise<void>;
}

export type BusyTime = {
  start: Date;
  /** Exclusive. */
  end: Date;
  /** What the user is busy with, where Rallly may read it. */
  event?: BusyEvent;
};

export type BusyEvent = {
  title: string | null;
  /** The color of the calendar it is in. */
  color: string | null;
  /**
   * The calendar dates (YYYY-MM-DD) an all-day event covers, `end` exclusive.
   * They are the same dates in every time zone.
   */
  dates: { start: string; end: string } | null;
};

export type BusyEventsResult = {
  events: (Pick<BusyTime, "start" | "end"> &
    Omit<BusyEvent, "color"> & { calendarId: string })[];
  failures: { calendarId: string; error: unknown }[];
};

export type BusyTimesResult = {
  busyTimes: BusyTime[];
  /** The errors of the requests that failed. */
  requestErrors: unknown[];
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
