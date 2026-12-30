import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import type * as z from "zod";
import type {
  CalendarProviderError,
  CalendarService,
} from "@/features/calendars/types";
import {
  graphCalendarsSchema,
  graphCalendarViewSchema,
  graphErrorSchema,
  isMissingMailboxError,
  MicrosoftGraphError,
  toBusyTimes,
  toOutlookCalendarError,
} from "./utils";

const CALENDARS_URL = "https://graph.microsoft.com/v1.0/me/calendars";

const LIST_REQUEST_TIMEOUT_MS = 30_000;
const BUSY_REQUEST_TIMEOUT_MS = 10_000;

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
  const getPage = <T>(url: string, schema: z.ZodType<Page<T>>) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal,
        });
        if (!response.ok) {
          const body = graphErrorSchema.safeParse(
            await response.json().catch(() => null),
          );
          throw new MicrosoftGraphError({
            status: response.status,
            code: body.data?.error.code,
          });
        }
        return schema.parse(await response.json());
      },
      catch: toOutlookCalendarError,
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
        const page: Page<T> = yield* getPage(nextUrl, schema);
        items.push(...page.value);
        nextUrl = page["@odata.nextLink"];
      }
      return items;
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () =>
          Effect.fail(
            toOutlookCalendarError(
              new Error("Microsoft Graph request timed out"),
            ),
          ),
      }),
    );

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

  const notSupported = (what: string) =>
    toOutlookCalendarError(new Error(`${what} in Outlook is not supported`));

  return {
    listCalendars: Effect.fn("OutlookCalendar.listCalendars")(function* () {
      const url = new URL(CALENDARS_URL);
      url.searchParams.set("$select", "id,name,hexColor,isDefaultCalendar");
      url.searchParams.set("$top", CALENDARS_PAGE_SIZE);
      const calendars = yield* getAllPages({
        url,
        schema: graphCalendarsSchema,
        timeoutMs: LIST_REQUEST_TIMEOUT_MS,
      });
      return calendars.map((calendar) => ({
        id: calendar.id,
        name: calendar.name || "No name",
        isPrimary: Boolean(calendar.isDefaultCalendar),
        // Outlook does not say which calendars the user has ticked.
        isSelected: Boolean(calendar.isDefaultCalendar),
        isDeleted: false,
        // Rallly does not create events in Outlook yet (RAL-1897).
        isWritable: false,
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
                try: () => toBusyTimes({ events, start, end, timeZone }),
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
          error: notSupported("Reading events"),
        })),
      }),

    // Not reached: `canCreateCalendarEvents` is false for Microsoft (RAL-1897).
    createEvent: () => Effect.fail(notSupported("Creating events")),
    removeEvent: () => Effect.fail(notSupported("Removing events")),
  };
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
