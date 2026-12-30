import "server-only";

import type { calendar_v3 } from "@googleapis/calendar";
import { calendar } from "@googleapis/calendar";
import type {
  BusyEventsResult,
  BusyTimesResult,
  CalendarEventInput,
  CalendarInfo,
  CalendarService,
} from "@/features/calendars/types";
import type { GoogleAuthClient } from "@/features/credentials/google/service";
import {
  getCalendarErrorReasons,
  getGoogleErrorStatus,
  toBusyEvents,
  toBusyTimes,
  toGoogleEvent,
} from "./utils";

// A finalize request waits for these calls. Google's client would otherwise
// wait without limit and repeat a failed request on its own.
const EVENT_REQUEST_OPTIONS = { timeout: 5_000, retry: false };
const LIST_REQUEST_OPTIONS = { timeout: 30_000 };
const BUSY_REQUEST_OPTIONS = { timeout: 10_000, retry: false };

// Only what is shown, and what says whether the event takes up time.
const BUSY_EVENT_FIELDS =
  "nextPageToken,timeZone,items(summary,start,end,status,transparency,eventType,attendees(self,responseStatus))";
const BUSY_EVENTS_PAGE_SIZE = 2_500;

// The furthest apart the clocks of two time zones can be (UTC-12 and UTC+14).
const MAX_TIME_ZONE_DIFFERENCE_MS = 26 * 60 * 60 * 1000;

// The most calendars Google answers for in one free/busy request.
const BUSY_REQUEST_MAX_CALENDARS = 50;

export class GoogleCalendarService implements CalendarService {
  private readonly client: calendar_v3.Calendar;
  constructor({ auth }: { auth: GoogleAuthClient }) {
    this.client = calendar({ version: "v3", auth });
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const calendarList = await this.client.calendarList.list(
      {},
      LIST_REQUEST_OPTIONS,
    );

    if (!calendarList.data.items) {
      return [];
    }

    return calendarList.data.items.map((item) => ({
      id: item.id as string,
      timeZone: item.timeZone ?? undefined,
      name: item.summary ?? "No name",
      isPrimary: Boolean(item.primary),
      isSelected: Boolean(item.selected),
      isDeleted: Boolean(item.deleted),
      // The scope for creating events covers only calendars the user owns.
      isWritable: item.accessRole === "owner",
      _rawData: item,
    }));
  }

  async listBusyTimes({
    calendarIds,
    start,
    end,
  }: {
    calendarIds: string[];
    start: Date;
    end: Date;
  }): Promise<BusyTimesResult> {
    const batches: string[][] = [];
    for (let i = 0; i < calendarIds.length; i += BUSY_REQUEST_MAX_CALENDARS) {
      batches.push(calendarIds.slice(i, i + BUSY_REQUEST_MAX_CALENDARS));
    }
    const results = await Promise.allSettled(
      batches.map((ids) =>
        this.client.freebusy.query(
          {
            requestBody: {
              timeMin: start.toISOString(),
              timeMax: end.toISOString(),
              items: ids.map((id) => ({ id })),
            },
          },
          BUSY_REQUEST_OPTIONS,
        ),
      ),
    );
    const answers = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.data] : [],
    );
    return {
      busyTimes: answers.flatMap(toBusyTimes),
      requestErrors: results.flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      ),
      calendarErrorReasons: answers.flatMap(getCalendarErrorReasons),
    };
  }

  async listBusyEvents({
    calendarIds,
    start,
    end,
  }: {
    calendarIds: string[];
    start: Date;
    end: Date;
  }): Promise<BusyEventsResult> {
    const results = await Promise.all(
      calendarIds.map(async (calendarId) => {
        try {
          const events = await this.listCalendarBusyEvents({
            calendarId,
            start,
            end,
          });
          return { calendarId, events };
        } catch (error) {
          return { calendarId, error };
        }
      }),
    );
    return {
      events: results.flatMap(({ calendarId, events = [] }) =>
        events.map((event) => ({ ...event, calendarId })),
      ),
      failures: results.flatMap((result) =>
        "error" in result
          ? [{ calendarId: result.calendarId, error: result.error }]
          : [],
      ),
    };
  }

  /**
   * An all-day event is shown on its date in any time zone, but Google finds it
   * by the calendar's own midnights. So this can return all-day events up to
   * about a day outside the period.
   */
  private async listCalendarBusyEvents({
    calendarId,
    start,
    end,
  }: {
    calendarId: string;
    start: Date;
    end: Date;
  }) {
    const events: ReturnType<typeof toBusyEvents> = [];
    let pageToken: string | undefined;
    do {
      const { data } = await this.client.events.list(
        {
          calendarId,
          timeMin: new Date(
            start.getTime() - MAX_TIME_ZONE_DIFFERENCE_MS,
          ).toISOString(),
          timeMax: new Date(
            end.getTime() + MAX_TIME_ZONE_DIFFERENCE_MS,
          ).toISOString(),
          // Lists each occurrence of a recurring event.
          singleEvents: true,
          // Leaves only the user in a longer guest list.
          maxAttendees: 1,
          maxResults: BUSY_EVENTS_PAGE_SIZE,
          fields: BUSY_EVENT_FIELDS,
          pageToken,
        },
        BUSY_REQUEST_OPTIONS,
      );
      events.push(
        ...toBusyEvents(data).filter(
          (event) => event.dates || (event.start < end && event.end > start),
        ),
      );
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return events;
  }

  async createEvent({
    calendarId,
    event,
  }: {
    calendarId: string;
    event: CalendarEventInput;
  }) {
    try {
      const { data } = await this.client.events.insert(
        {
          calendarId,
          sendUpdates: "all",
          requestBody: toGoogleEvent(event),
        },
        EVENT_REQUEST_OPTIONS,
      );
      return { url: getEventUrl(data) };
    } catch (error) {
      // The id is taken by an earlier attempt whose answer never arrived.
      if (getGoogleErrorStatus(error) !== 409) {
        throw error;
      }
      const { data } = await this.client.events.get(
        { calendarId, eventId: event.id },
        EVENT_REQUEST_OPTIONS,
      );
      // The host deleted it since, and a deleted event keeps its id.
      if (data.status === "cancelled") {
        throw error;
      }
      return { url: getEventUrl(data) };
    }
  }

  async removeEvent({
    calendarId,
    eventId,
    notifyGuests,
  }: {
    calendarId: string;
    eventId: string;
    notifyGuests: boolean;
  }) {
    try {
      await this.client.events.delete(
        {
          calendarId,
          eventId,
          sendUpdates: notifyGuests ? "all" : "none",
        },
        EVENT_REQUEST_OPTIONS,
      );
    } catch (error) {
      const status = getGoogleErrorStatus(error);
      if (status !== 404 && status !== 410) {
        throw error;
      }
    }
  }
}

function getEventUrl(event: calendar_v3.Schema$Event) {
  return event.htmlLink ?? "https://calendar.google.com/calendar";
}
