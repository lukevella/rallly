import * as z from "zod";
import type {
  BusyTime,
  CalendarEventInput,
  CalendarRequestFailure,
} from "@/features/calendars/types";
import { CalendarProviderError } from "@/features/calendars/types";
import { wallTimeToInstant } from "@/lib/datetime/wall-time";
import { OAuth2RequestError } from "@/lib/oauth/errors";

/**
 * Microsoft Graph refused a request. Holds nothing of the request or the
 * answer but the error's code, so it can be logged.
 */
export class MicrosoftGraphError extends Error {
  status: number;
  code: string | undefined;
  constructor({ status, code }: { status: number; code: string | undefined }) {
    super(`Microsoft Graph request failed: ${status} ${code ?? "unknown"}`);
    this.name = "MicrosoftGraphError";
    this.status = status;
    this.code = code;
  }
}

export const graphErrorSchema = z.object({
  error: z.object({ code: z.string() }),
});

/** What may be logged of a failed request. */
export function describeMicrosoftError(error: unknown) {
  if (error instanceof MicrosoftGraphError) {
    return {
      errorName: error.name,
      status: error.status,
      providerReason: error.code,
    };
  }
  // Its description can name the account.
  if (error instanceof OAuth2RequestError) {
    return { errorName: error.name, providerReason: error.code };
  }
  return { err: error };
}

const REVOKED_GRANT_CODES = [
  "invalid_grant",
  "interaction_required",
  "consent_required",
];

export function getMicrosoftRequestFailure(
  error: unknown,
): CalendarRequestFailure {
  if (error instanceof OAuth2RequestError) {
    return REVOKED_GRANT_CODES.includes(error.code)
      ? "access_revoked"
      : "refused";
  }
  if (!(error instanceof MicrosoftGraphError)) {
    return "unreachable";
  }
  const { status } = error;
  if (status === 401) {
    return "access_revoked";
  }
  return status === 408 || status === 429 || status >= 500
    ? "unreachable"
    : "refused";
}

export function toOutlookCalendarError(cause: unknown) {
  return new CalendarProviderError({
    reason: getMicrosoftRequestFailure(cause),
    details: describeMicrosoftError(cause),
    cause,
  });
}

/** The account has no Outlook mailbox, and so no calendars. */
export function isMissingMailboxError(error: unknown) {
  return (
    error instanceof MicrosoftGraphError &&
    (error.code === "MailboxNotEnabledForRESTAPI" ||
      error.code === "MailboxNotSupportedForRESTAPI")
  );
}

export const graphCalendarsSchema = z.object({
  value: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish(),
      hexColor: z.string().nullish(),
      isDefaultCalendar: z.boolean().nullish(),
      canEdit: z.boolean().nullish(),
      owner: z.object({ address: z.string().nullish() }).nullish(),
    }),
  ),
  "@odata.nextLink": z.string().optional(),
});

type GraphCalendar = z.infer<typeof graphCalendarsSchema>["value"][number];

/**
 * The ids of the calendars that are the user's own. Outlook also lists those
 * others shared with them, some of which they may write to. The main calendar
 * is always theirs, so its owner is who the others are compared with: the
 * address can differ from the one the user signs in with.
 */
export function getOwnedCalendarIds(calendars: GraphCalendar[]) {
  const getOwner = ({ owner }: GraphCalendar) => owner?.address?.toLowerCase();
  const main = calendars.find((calendar) => calendar.isDefaultCalendar);
  const user = main && getOwner(main);
  return new Set(
    calendars
      .filter(
        (calendar) =>
          calendar.canEdit &&
          (calendar === main || (user && getOwner(calendar) === user)),
      )
      .map(({ id }) => id),
  );
}

export const graphEventSchema = z.object({
  id: z.string(),
  webLink: z.string().nullish(),
});

export const graphEventsSchema = z.object({
  value: z.array(graphEventSchema),
  "@odata.nextLink": z.string().optional(),
});

/**
 * Microsoft gives an event its own id, which is lost when its answer is. So
 * Rallly's id is kept on the event as well, in a property only apps can see.
 */
const EVENT_ID_PROPERTY =
  "String {0903f5eb-306a-4d67-80cb-1f554d9c400a} Name RalllyEventId";

/** Finds the event with this id of Rallly's. The id is hexadecimal. */
export function getEventIdFilter(eventId: string) {
  return `singleValueExtendedProperties/Any(ep: ep/id eq '${EVENT_ID_PROPERTY}' and ep/value eq '${eventId}')`;
}

export function toGraphEvent({
  id,
  title,
  description,
  location,
  start,
  end,
  allDay,
  guests,
  showGuestList,
}: CalendarEventInput) {
  // Always in UTC: Microsoft accepts only some of the names time zones have,
  // and shows everyone their own time anyway. An all-day event starts and ends
  // at midnight UTC already.
  const toEventTime = (date: Date) => ({
    dateTime: date.toISOString().slice(0, 19),
    timeZone: "UTC",
  });
  return {
    subject: title,
    body: { contentType: "text", content: description ?? "" },
    location: location ? { displayName: location } : undefined,
    start: toEventTime(start),
    end: toEventTime(end),
    isAllDay: allDay,
    attendees: guests.map(({ name, email }) => ({
      type: "required",
      emailAddress: { name, address: email },
    })),
    hideAttendees: !showGuestList,
    // Makes Microsoft ignore a repeat of a request it is still working on.
    transactionId: id,
    singleValueExtendedProperties: [{ id: EVENT_ID_PROPERTY, value: id }],
  };
}

export const graphCalendarViewSchema = z.object({
  value: z.array(
    z.object({
      start: z.object({ dateTime: z.string() }),
      end: z.object({ dateTime: z.string() }),
      isAllDay: z.boolean().nullish(),
      isCancelled: z.boolean().nullish(),
      showAs: z.string().nullish(),
    }),
  ),
  "@odata.nextLink": z.string().optional(),
});

type GraphEvent = z.infer<typeof graphCalendarViewSchema>["value"][number];

const isMidnight = (dateTime: string) => /T00:00:00(\.0+)?$/.test(dateTime);

/**
 * When the events make the user busy between two instants. Their times are in
 * UTC, except that an all-day event is given as midnight to midnight on no
 * particular clock. It lasts from midnight to midnight for the user.
 */
export function toBusyTimes({
  events,
  start,
  end,
  timeZone,
}: {
  events: GraphEvent[];
  start: Date;
  end: Date;
  timeZone: string;
}): Pick<BusyTime, "start" | "end">[] {
  return events
    .filter(
      ({ isCancelled, showAs }) =>
        !isCancelled && showAs !== "free" && showAs !== "workingElsewhere",
    )
    .map((event) => {
      const isFloating =
        event.isAllDay &&
        isMidnight(event.start.dateTime) &&
        isMidnight(event.end.dateTime);
      const zone = isFloating ? timeZone : "UTC";
      return {
        start: wallTimeToInstant(event.start.dateTime, zone),
        end: wallTimeToInstant(event.end.dateTime, zone),
      };
    })
    .filter(
      (time) => time.start < time.end && time.start < end && time.end > start,
    );
}
