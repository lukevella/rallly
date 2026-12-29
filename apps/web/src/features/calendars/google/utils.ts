import type { calendar_v3 } from "@googleapis/calendar";
import * as z from "zod";
import type {
  BusyTime,
  CalendarEventInput,
  CalendarRequestFailure,
} from "@/features/calendars/types";
import { toISODate } from "@/lib/datetime/utils";

const googleCalendarErrorSchema = z.object({
  response: z.object({
    status: z.number(),
    data: z
      .object({
        // The token endpoint names the error; the Calendar API lists reasons.
        error: z.union([
          z.string(),
          z.object({
            errors: z
              .array(z.object({ reason: z.string().optional() }))
              .optional(),
          }),
        ]),
      })
      .optional()
      .catch(undefined),
  }),
});

function parseGoogleCalendarError(error: unknown) {
  const parsed = googleCalendarErrorSchema.safeParse(error);
  if (!parsed.success) {
    return null;
  }
  const { status, data } = parsed.data.response;
  return {
    status,
    reason:
      typeof data?.error === "string"
        ? data.error
        : data?.error.errors?.find((detail) => detail.reason)?.reason,
  };
}

export function getGoogleErrorStatus(error: unknown) {
  return parseGoogleCalendarError(error)?.status;
}

/**
 * What may be logged of a failed request. Google's client keeps the request on
 * its errors, with the guests' names and addresses or the refresh token.
 */
export function describeGoogleError(error: unknown) {
  if (!(error instanceof Error) || !("config" in error)) {
    return { err: error };
  }
  const parsed = parseGoogleCalendarError(error);
  return {
    errorName: error.name,
    errorCode: "code" in error ? error.code : undefined,
    status: parsed?.status,
    providerReason: parsed?.reason,
  };
}

/** See https://developers.google.com/workspace/calendar/api/guides/errors */
export function getGoogleRequestFailure(
  error: unknown,
): CalendarRequestFailure {
  const parsed = parseGoogleCalendarError(error);
  if (!parsed) {
    return "unreachable";
  }
  const { status, reason } = parsed;
  if (
    status === 401 ||
    reason === "invalid_grant" ||
    reason === "insufficientPermissions"
  ) {
    return "access_revoked";
  }
  if (
    status === 408 ||
    status === 429 ||
    status >= 500 ||
    reason === "rateLimitExceeded" ||
    reason === "userRateLimitExceeded"
  ) {
    return "unreachable";
  }
  return "refused";
}

/** A calendar Google can't read has errors in place of times, and is left out. */
export function toBusyTimes({
  calendars,
}: calendar_v3.Schema$FreeBusyResponse): BusyTime[] {
  return Object.values(calendars ?? {}).flatMap(({ busy = [] }) =>
    busy.flatMap(({ start, end }) =>
      start && end ? [{ start: new Date(start), end: new Date(end) }] : [],
    ),
  );
}

/** Without the calendar ids, which are often email addresses. */
export function getCalendarErrorReasons({
  calendars,
}: calendar_v3.Schema$FreeBusyResponse) {
  return Object.values(calendars ?? {}).flatMap(({ errors = [] }) =>
    errors.map(({ reason }) => reason ?? "unknown"),
  );
}

export function toGoogleEvent({
  id,
  title,
  description,
  location,
  start,
  end,
  allDay,
  timeZone,
  guests,
  showGuestList,
}: CalendarEventInput): calendar_v3.Schema$Event {
  const toEventTime = (date: Date) =>
    allDay
      ? { date: toISODate(date) }
      : { dateTime: date.toISOString(), timeZone: timeZone ?? undefined };
  return {
    id,
    summary: title,
    description,
    location,
    start: toEventTime(start),
    end: toEventTime(end),
    // No reply status: how someone voted is not theirs to find in an invite.
    attendees: guests.map(({ name, email }) => ({ displayName: name, email })),
    guestsCanSeeOtherGuests: showGuestList,
  };
}
