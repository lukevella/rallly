import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import type * as z from "zod";
import type {
  BusyEventsResult,
  BusyTime,
  BusyTimesResult,
  CalendarInfo,
  CalendarService,
} from "@/features/calendars/types";
import {
  graphCalendarsSchema,
  graphCalendarViewSchema,
  graphErrorSchema,
  isMissingMailboxError,
  MicrosoftGraphError,
  toBusyTimes,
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

export class OutlookCalendarService implements CalendarService {
  private readonly accessToken: string;
  constructor({ accessToken }: { accessToken: string }) {
    this.accessToken = accessToken;
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const url = new URL(CALENDARS_URL);
    url.searchParams.set("$select", "id,name,hexColor,isDefaultCalendar");
    url.searchParams.set("$top", CALENDARS_PAGE_SIZE);
    const calendars = await this.getAllPages({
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
  }

  // Microsoft's free/busy request answers only for work accounts, and only
  // for their main calendar, so the times are read from the events.
  async listBusyTimes({
    calendarIds,
    start,
    end,
    timeZone,
  }: {
    calendarIds: string[];
    start: Date;
    end: Date;
    timeZone: string;
  }): Promise<BusyTimesResult> {
    const busyTimes: BusyTime[] = [];
    const requestErrors: unknown[] = [];
    const calendarErrorReasons: string[] = [];
    for (let i = 0; i < calendarIds.length; i += MAX_CONCURRENT_REQUESTS) {
      const results = await Promise.allSettled(
        calendarIds
          .slice(i, i + MAX_CONCURRENT_REQUESTS)
          .map((calendarId) => this.listEvents({ calendarId, start, end })),
      );
      for (const result of results) {
        if (result.status === "fulfilled") {
          busyTimes.push(
            ...toBusyTimes({ events: result.value, start, end, timeZone }),
          );
        } else if (
          // The calendar is gone or no longer shared. The others still work.
          result.reason instanceof MicrosoftGraphError &&
          (result.reason.status === 403 || result.reason.status === 404)
        ) {
          calendarErrorReasons.push(result.reason.code ?? "unknown");
        } else {
          requestErrors.push(result.reason);
        }
      }
    }
    return { busyTimes, requestErrors, calendarErrorReasons };
  }

  // Rallly doesn't read titles in Outlook, so a calendar asked for is reported
  // and its busy times are used instead.
  async listBusyEvents({
    calendarIds,
  }: {
    calendarIds: string[];
  }): Promise<BusyEventsResult> {
    return {
      events: [],
      failures: calendarIds.map((calendarId) => ({
        calendarId,
        error: new Error("Reading events in Outlook is not supported"),
      })),
    };
  }

  // Not reached: `canCreateCalendarEvents` is false for Microsoft (RAL-1897).
  async createEvent(): Promise<{ url: string }> {
    throw new Error("Creating events in Outlook is not supported");
  }

  async removeEvent(): Promise<void> {
    throw new Error("Removing events from Outlook is not supported");
  }

  private listEvents({
    calendarId,
    start,
    end,
  }: {
    calendarId: string;
    start: Date;
    end: Date;
  }) {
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
    return this.getAllPages({
      url,
      schema: graphCalendarViewSchema,
      timeoutMs: BUSY_REQUEST_TIMEOUT_MS,
    });
  }

  private async getAllPages<T>({
    url,
    schema,
    timeoutMs,
  }: {
    url: URL;
    schema: z.ZodType<{ value: T[]; "@odata.nextLink"?: string }>;
    /** For all pages together. */
    timeoutMs: number;
  }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const items: T[] = [];
    let nextUrl: string | undefined = url.toString();
    while (nextUrl) {
      const response: Response = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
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
      const page = schema.parse(await response.json());
      items.push(...page.value);
      nextUrl = page["@odata.nextLink"];
    }
    return items;
  }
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
        yield* Effect.tryPromise({
          try: () =>
            new OutlookCalendarService({ accessToken }).listCalendars(),
          catch: (cause) =>
            isMissingMailboxError(cause)
              ? new MissingMailboxError()
              : new MailboxCheckError({ cause }),
        });
      }),
    }),
  );
}
