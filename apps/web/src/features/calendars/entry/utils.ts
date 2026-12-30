import type { CalendarEventInput } from "@/features/calendars/types";
import { anchorFloatingTime } from "@/lib/datetime/wall-time";
import { CALENDAR_ENTRY_REMOVAL_DELAYS_MS } from "./constants";

/**
 * The id Rallly gives an event in the provider's calendar, always the same
 * for one scheduled event. Google allows only 0-9 and a-v.
 */
export function getProviderEventId(scheduledEventId: string) {
  return Buffer.from(scheduledEventId, "utf8").toString("hex");
}

/** When to try a removal again, or null when it was the last try. */
export function getNextRemovalAttemptAt({
  attempts,
  now,
}: {
  /** Tries made so far, the one that just failed included. */
  attempts: number;
  now: Date;
}) {
  const delay = CALENDAR_ENTRY_REMOVAL_DELAYS_MS[attempts - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay);
}

/**
 * Whether canceling the event emails its guests even when the host chose not
 * to. Outlook always does, and has no way to remove an event quietly.
 */
export function alwaysNotifiesGuests(
  entry: { provider: string; status: string } | null,
) {
  return (
    entry?.provider === "microsoft" &&
    (entry.status === "created" || entry.status === "pending")
  );
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function buildCalendarEventInput({
  event,
  locationText,
  conferencingUri,
  pollUrl,
  guests,
  organizerEmail,
  fallbackTimeZone,
  showGuestList,
}: {
  event: {
    id: string;
    title: string;
    description: string | null;
    start: Date;
    end: Date;
    allDay: boolean;
    timeZone: string | null;
  };
  locationText: string | undefined;
  conferencingUri: string | undefined;
  /** Left out when the space has removed Rallly branding. */
  pollUrl: string | undefined;
  guests: { name: string; email: string }[];
  /** The account that owns the calendar. */
  organizerEmail: string | undefined;
  /** Anchors a floating time, which a calendar event cannot have. */
  fallbackTimeZone: string;
  showGuestList: boolean;
}): CalendarEventInput {
  const isFloating = !event.allDay && !event.timeZone;
  const { start, end } =
    (isFloating
      ? anchorFloatingTime({
          start: event.start,
          end: event.end,
          timeZone: fallbackTimeZone,
        })
      : undefined) ?? event;
  return {
    id: getProviderEventId(event.id),
    title: event.title,
    description:
      [event.description, conferencingUri, pollUrl]
        .filter(Boolean)
        .join("\n\n") || undefined,
    location: locationText || conferencingUri,
    start,
    end,
    allDay: event.allDay,
    timeZone: event.allDay ? null : (event.timeZone ?? fallbackTimeZone),
    // The host organizes the event, so an invite to the same account would
    // only be one to themselves.
    guests: guests
      .map(({ name, email }) => ({ name, email: email.trim() }))
      .filter(
        ({ email }) =>
          !organizerEmail ||
          normalizeEmail(email) !== normalizeEmail(organizerEmail),
      ),
    showGuestList,
  };
}
