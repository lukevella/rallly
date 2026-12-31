import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import type * as z from "zod";
import type {
  CalendarProviderError,
  CalendarService,
} from "@/features/calendars/types";
import {
  getEventIdFilter,
  getOwnedCalendarIds,
  graphCalendarsSchema,
  graphCalendarViewSchema,
  graphErrorSchema,
  graphEventSchema,
  graphEventsSchema,
  isMissingMailboxError,
  MicrosoftGraphError,
  toBusyTimes,
  toGraphEvent,
  toOutlookCalendarError,
} from "./utils";

const CALENDARS_URL = "https://graph.microsoft.com/v1.0/me/calendars";

const LIST_REQUEST_TIMEOUT_MS = 30_000;
const BUSY_REQUEST_TIMEOUT_MS = 10_000;
const EVENT_REQUEST_TIMEOUT_MS = 5_000;

const CALENDARS_PAGE_SIZE = "100";
// The most events Microsoft returns in one page.
const EVENTS_PAGE_SIZE = "1000";

// Microsoft refuses more requests than this at once for one mailbox.
const MAX_CONCURRENT_REQUESTS = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

type Page<T> = { value: T[]; "@odata.nextLink"?: string };

/** The calendars of the Microsoft account that the token is for. */
export function createOutlookCalendar({
  accessToken,
}: {
  accessToken: string;
}): CalendarService {
  /** Returns what `read` makes of the answer. */
  const request = <T>({
    url,
    method,
    body,
    read,
  }: {
    url: string;
    method?: "POST" | "DELETE";
    body?: object;
    read: (response: Response) => Promise<T>;
  }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal,
        });
        if (!response.ok) {
          const parsed = graphErrorSchema.safeParse(
            await response.json().catch(() => null),
          );
          throw new MicrosoftGraphError({
            status: response.status,
            code: parsed.data?.error.code,
          });
        }
        return read(response);
      },
      catch: toOutlookCalendarError,
    });

  const withTimeout = (duration: number) =>
    Effect.timeoutOrElse({
      duration,
      orElse: () =>
        Effect.fail(
          toOutlookCalendarError(
            new Error("Microsoft Graph request timed out"),
          ),
        ),
    });

  const getAllPages = <T>({
    url,
    schema,
    timeoutMs,
  }: {
    url: URL;
    schema: z.ZodType<Page<T>>;
    /** For all pages together. */
    timeoutMs: number;
  }) =>
    Effect.gen(function* () {
      const items: T[] = [];
      let nextUrl: string | undefined = url.toString();
      while (nextUrl) {
        const page: Page<T> = yield* request({
          url: nextUrl,
          read: async (response) => schema.parse(await response.json()),
        });
        items.push(...page.value);
        nextUrl = page["@odata.nextLink"];
      }
      return items;
    }).pipe(withTimeout(timeoutMs));

  const getEventsUrl = (calendarId: string) =>
    `${CALENDARS_URL}/${encodeURIComponent(calendarId)}/events`;

  /** The events in the calendar that Rallly created with this id. */
  const findEvents = ({
    calendarId,
    eventId,
  }: {
    calendarId: string;
    eventId: string;
  }) =>
    getAllPages({
      url: new URL(
        `${getEventsUrl(calendarId)}?$select=id,webLink&$filter=${encodeURIComponent(getEventIdFilter(eventId))}`,
      ),
      schema: graphEventsSchema,
      timeoutMs: EVENT_REQUEST_TIMEOUT_MS,
    });

  const listEvents = ({
    calendarId,
    start,
    end,
  }: {
    calendarId: string;
    start: Date;
    end: Date;
  }) => {
    const url = new URL(
      `${CALENDARS_URL}/${encodeURIComponent(calendarId)}/calendarView`,
    );
    // A day more on each side, because Microsoft places all-day events in UTC
    // and the user's day can start or end well before or after that.
    url.searchParams.set(
      "startDateTime",
      new Date(start.getTime() - DAY_MS).toISOString(),
    );
    url.searchParams.set(
      "endDateTime",
      new Date(end.getTime() + DAY_MS).toISOString(),
    );
    url.searchParams.set("$select", "start,end,isAllDay,isCancelled,showAs");
    url.searchParams.set("$top", EVENTS_PAGE_SIZE);
    return getAllPages({
      url,
      schema: graphCalendarViewSchema,
      timeoutMs: BUSY_REQUEST_TIMEOUT_MS,
    });
  };

  return {
    listCalendars: Effect.fn("OutlookCalendar.listCalendars")(function* () {
      const url = new URL(CALENDARS_URL);
      url.searchParams.set(
        "$select",
        "id,name,hexColor,isDefaultCalendar,canEdit,owner",
      );
      url.searchParams.set("$top", CALENDARS_PAGE_SIZE);
      const calendars = yield* getAllPages({
        url,
        schema: graphCalendarsSchema,
        timeoutMs: LIST_REQUEST_TIMEOUT_MS,
      });
      const ownedIds = getOwnedCalendarIds(calendars);
      // Without the owner, who is someone else for a shared calendar.
      return calendars.map(({ owner: _, ...calendar }) => ({
        id: calendar.id,
        name: calendar.name || "No name",
        isPrimary: Boolean(calendar.isDefaultCalendar),
        // Outlook does not say which calendars the user has ticked.
        isSelected: Boolean(calendar.isDefaultCalendar),
        isDeleted: false,
        // The user can also write to calendars shared with them, but an event
        // there would come from the calendar's owner.
        isWritable: ownedIds.has(calendar.id),
        _rawData: calendar,
      }));
    }),

    // Microsoft's free/busy request answers only for work accounts, and only
    // for their main calendar, so the times are read from the events.
    listBusyTimes: Effect.fn("OutlookCalendar.listBusyTimes")(function* ({
      calendarIds,
      start,
      end,
      timeZone,
    }) {
      const [busyTimes, errors] = yield* Effect.partition(
        calendarIds,
        (calendarId) =>
          listEvents({ calendarId, start, end }).pipe(
            Effect.flatMap((events) =>
              Effect.try({
                try: () =>
                  toBusyTimes({ events, start, end, timeZone }).map((time) => ({
                    ...time,
                    calendarId,
                  })),
                catch: toOutlookCalendarError,
              }),
            ),
          ),
        { concurrency: MAX_CONCURRENT_REQUESTS },
      );
      const requestErrors: CalendarProviderError[] = [];
      const calendarErrorReasons: string[] = [];
      for (const error of errors) {
        const { cause } = error;
        if (
          // The calendar is gone or no longer shared. The others still work.
          cause instanceof MicrosoftGraphError &&
          (cause.status === 403 || cause.status === 404)
        ) {
          calendarErrorReasons.push(cause.code ?? "unknown");
        } else {
          requestErrors.push(error);
        }
      }
      return {
        busyTimes: busyTimes.flat(),
        requestErrors,
        calendarErrorReasons,
      };
    }),

    // Rallly doesn't read titles in Outlook, so a calendar asked for is
    // reported and its busy times are used instead.
    listBusyEvents: ({ calendarIds }) =>
      Effect.succeed({
        events: [],
        failures: calendarIds.map((calendarId) => ({
          calendarId,
          error: toOutlookCalendarError(
            new Error("Reading events in Outlook is not supported"),
          ),
        })),
      }),

    // An earlier attempt whose answer never arrived may have created the event,
    // so it is looked for first. `transactionId` alone is not enough: Microsoft
    // doesn't say how long it remembers one.
    createEvent: Effect.fn("OutlookCalendar.createEvent")(function* ({
      calendarId,
      event,
    }) {
      const findExisting = findEvents({ calendarId, eventId: event.id }).pipe(
        Effect.map((events) => events[0]),
      );
      const existing = yield* findExisting;
      if (existing) {
        return { url: getEventUrl(existing) };
      }
      const created = yield* request({
        url: getEventsUrl(calendarId),
        method: "POST",
        body: toGraphEvent(event),
        read: async (response) => graphEventSchema.parse(await response.json()),
      }).pipe(
        withTimeout(EVENT_REQUEST_TIMEOUT_MS),
        // Refused as a repeat of an attempt that finished since the search.
        Effect.catchIf(
          ({ reason }) => reason === "refused",
          (error) =>
            findExisting.pipe(
              Effect.flatMap((found) =>
                found ? Effect.succeed(found) : Effect.fail(error),
              ),
            ),
        ),
      );
      return { url: getEventUrl(created) };
    }),

    removeEvent: Effect.fn("OutlookCalendar.removeEvent")(function* ({
      calendarId,
      eventId,
    }) {
      yield* findEvents({ calendarId, eventId }).pipe(
        Effect.flatMap((events) =>
          Effect.forEach(
            events,
            ({ id }) =>
              request({
                url: `${getEventsUrl(calendarId)}/${encodeURIComponent(id)}`,
                method: "DELETE",
                read: async () => {},
              }).pipe(withTimeout(EVENT_REQUEST_TIMEOUT_MS)),
            { discard: true },
          ),
        ),
        // The calendar is gone, or the event since it was found.
        Effect.catchIf(
          ({ cause }) =>
            cause instanceof MicrosoftGraphError && cause.status === 404,
          () => Effect.void,
        ),
      );
    }),
  };
}

function getEventUrl({ webLink }: { webLink?: string | null }) {
  return webLink ?? "https://outlook.office.com/calendar";
}

/** The account can sign in, but has no Outlook mailbox and so no calendars. */
export class MissingMailboxError extends Data.TaggedError(
  "MissingMailboxError",
) {}

/** The mailbox could not be checked; `cause` is the error of the request. */
export class MailboxCheckError extends Data.TaggedError("MailboxCheckError")<{
  cause: unknown;
}> {}

/** Tells whether a Microsoft account has a mailbox, before it is connected. */
export class OutlookMailbox extends Context.Service<
  OutlookMailbox,
  {
    check(params: {
      accessToken: string;
    }): Effect.Effect<void, MissingMailboxError | MailboxCheckError>;
  }
>()("rallly/calendars/OutlookMailbox") {
  static readonly layer = Layer.succeed(
    OutlookMailbox,
    OutlookMailbox.of({
      check: Effect.fn("OutlookMailbox.check")(function* ({ accessToken }) {
        yield* createOutlookCalendar({ accessToken })
          .listCalendars()
          .pipe(
            Effect.mapError(({ cause }) =>
              isMissingMailboxError(cause)
                ? new MissingMailboxError()
                : new MailboxCheckError({ cause }),
            ),
          );
      }),
    }),
  );
}
