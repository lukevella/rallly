import * as z from "zod";
import type {
  BusyTime,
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
    }),
  ),
  "@odata.nextLink": z.string().optional(),
});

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
}): BusyTime[] {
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
