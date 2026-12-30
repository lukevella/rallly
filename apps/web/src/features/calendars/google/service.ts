import "server-only";

import type { calendar_v3 } from "@googleapis/calendar";
import { calendar } from "@googleapis/calendar";
import { Effect } from "effect";
import type { CalendarInfo, CalendarService } from "@/features/calendars/types";
import type { GoogleAuthClient } from "@/features/credentials/google/service";
import {
  getCalendarErrorReasons,
  getGoogleErrorStatus,
  toBusyEvents,
  toBusyTimes,
  toGoogleCalendarError,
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

/** What reads or builds Google's data goes in `run`, so it can't throw. */
const request = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: toGoogleCalendarError });

/** The calendars of the Google account that `auth` is signed in to. */
export function createGoogleCalendar({
  auth,
}: {
  auth: GoogleAuthClient;
}): CalendarService {
  const client = calendar({ version: "v3", auth });

  /**
   * An all-day event is shown on its date in any time zone, but Google finds it
   * by the calendar's own midnights. So this can return all-day events up to
   * about a day outside the period.
   */
  const listCalendarBusyEvents = Effect.fnUntraced(function* ({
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
      const page = yield* request(async () => {
        const { data } = await client.events.list(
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
        return {
          events: toBusyEvents(data),
          nextPageToken: data.nextPageToken ?? undefined,
        };
      });
      events.push(
        ...page.events.filter(
          (event) => event.dates || (event.start < end && event.end > start),
        ),
      );
      pageToken = page.nextPageToken;
    } while (pageToken);
    return events;
  });

  return {
    listCalendars: Effect.fn("GoogleCalendar.listCalendars")(() =>
      request(async () => {
        const { data } = await client.calendarList.list(
          {},
          LIST_REQUEST_OPTIONS,
        );
        return (data.items ?? []).map(
          (item): CalendarInfo => ({
            id: item.id as string,
            timeZone: item.timeZone ?? undefined,
            name: item.summary ?? "No name",
            isPrimary: Boolean(item.primary),
            isSelected: Boolean(item.selected),
            isDeleted: Boolean(item.deleted),
            // The scope for creating events covers only calendars the user owns.
            isWritable: item.accessRole === "owner",
            _rawData: item,
          }),
        );
      }),
    ),

    listBusyTimes: Effect.fn("GoogleCalendar.listBusyTimes")(function* ({
      calendarIds,
      start,
      end,
    }) {
      const batches: string[][] = [];
      for (let i = 0; i < calendarIds.length; i += BUSY_REQUEST_MAX_CALENDARS) {
        batches.push(calendarIds.slice(i, i + BUSY_REQUEST_MAX_CALENDARS));
      }
      const [answers, requestErrors] = yield* Effect.partition(
        batches,
        (ids) =>
          request(async () => {
            const { data } = await client.freebusy.query(
              {
                requestBody: {
                  timeMin: start.toISOString(),
                  timeMax: end.toISOString(),
                  items: ids.map((id) => ({ id })),
                },
              },
              BUSY_REQUEST_OPTIONS,
            );
            return {
              busyTimes: toBusyTimes(data),
              errorReasons: getCalendarErrorReasons(data),
            };
          }),
        { concurrency: "unbounded" },
      );
      return {
        busyTimes: answers.flatMap(({ busyTimes }) => busyTimes),
        requestErrors,
        calendarErrorReasons: answers.flatMap(
          ({ errorReasons }) => errorReasons,
        ),
      };
    }),

    listBusyEvents: Effect.fn("GoogleCalendar.listBusyEvents")(function* ({
      calendarIds,
      start,
      end,
    }) {
      const [events, failures] = yield* Effect.partition(
        calendarIds,
        (calendarId) =>
          listCalendarBusyEvents({ calendarId, start, end }).pipe(
            Effect.map((found) =>
              found.map((event) => ({ ...event, calendarId })),
            ),
            Effect.mapError((error) => ({ calendarId, error })),
          ),
        { concurrency: "unbounded" },
      );
      return { events: events.flat(), failures };
    }),

    createEvent: Effect.fn("GoogleCalendar.createEvent")(function* ({
      calendarId,
      event,
    }) {
      return yield* request(async () => {
        const { data } = await client.events.insert(
          {
            calendarId,
            sendUpdates: "all",
            requestBody: toGoogleEvent(event),
          },
          EVENT_REQUEST_OPTIONS,
        );
        return { url: getEventUrl(data) };
      }).pipe(
        // The id is taken by an earlier attempt whose answer never arrived.
        Effect.catchIf(
          ({ cause }) => getGoogleErrorStatus(cause) === 409,
          ({ cause }) =>
            request(async () => {
              const { data } = await client.events.get(
                { calendarId, eventId: event.id },
                EVENT_REQUEST_OPTIONS,
              );
              // The host deleted it since, and a deleted event keeps its id.
              if (data.status === "cancelled") {
                throw cause;
              }
              return { url: getEventUrl(data) };
            }),
        ),
      );
    }),

    removeEvent: Effect.fn("GoogleCalendar.removeEvent")(function* ({
      calendarId,
      eventId,
      notifyGuests,
    }) {
      yield* request(async () =>
        client.events.delete(
          {
            calendarId,
            eventId,
            sendUpdates: notifyGuests ? "all" : "none",
          },
          EVENT_REQUEST_OPTIONS,
        ),
      ).pipe(
        Effect.asVoid,
        Effect.catchIf(
          ({ cause }) => {
            const status = getGoogleErrorStatus(cause);
            return status === 404 || status === 410;
          },
          () => Effect.void,
        ),
      );
    }),
  };
}

function getEventUrl(event: calendar_v3.Schema$Event) {
  return event.htmlLink ?? "https://calendar.google.com/calendar";
}
