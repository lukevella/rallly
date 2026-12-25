"use client";

import type { PollCalendar } from "@/features/poll/types";
import { Trans } from "@/i18n/client";

/** The event isn't in the owner's calendar, and what happened to the invites. */
export function CalendarEventFailedText({
  calendar: { isOwner, sendsInvites },
}: {
  calendar: PollCalendar;
}) {
  return (
    <>
      {isOwner ? (
        <Trans
          i18nKey="calendarEventFailed"
          defaults="The event couldn't be added to your Google Calendar."
        />
      ) : (
        <Trans
          i18nKey="calendarEventFailedOwner"
          defaults="The event couldn't be added to the poll owner's Google Calendar."
        />
      )}
      {sendsInvites ? (
        <>
          {" "}
          <Trans
            i18nKey="calendarEventFailedInvites"
            defaults="Rallly emails the invites to the participants you chose instead."
          />
        </>
      ) : null}
    </>
  );
}
