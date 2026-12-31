"use client";

import { Link } from "@/components/link";
import { useBusyTimes } from "@/features/calendars/client";
import { BusyTimesProblemAlert } from "@/features/calendars/components/busy-times-problem-alert";
import { Trans } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import type { DateTimePickerProps } from "./types";
import WeekCalendar from "./week-calendar";
import { weekQueryPeriod } from "./week-calendar-utils";

/** The week view, with what is in the organizer's own calendars. */
export function BusyWeekCalendar(props: DateTimePickerProps) {
  const { weekStart, timeZone } = useDateTimeConfig();
  const viewerTimeZone = timeZone ?? getBrowserTimeZone();
  const { busyTimes, problem, needsEventAccess } = useBusyTimes({
    ...weekQueryPeriod(props.date ?? new Date(), {
      weekStart,
      viewerTimeZone,
      gridTimeZone: props.timeZone ?? viewerTimeZone,
    }),
    timeZone: viewerTimeZone,
    withEvents: true,
  });
  return (
    <>
      {problem ? (
        <div className="border-b p-3">
          <BusyTimesProblemAlert problem={problem} />
        </div>
      ) : null}
      <WeekCalendar {...props} busyTimes={busyTimes} />
      {needsEventAccess && !problem ? (
        <p className="border-t px-4 py-3 text-muted-foreground text-sm">
          <Trans
            i18nKey="weekCalendarNeedsEventAccess"
            defaults="To see your event titles here, <a>reconnect your calendar</a>"
            components={{
              // In a new tab, so an unfinished poll stays open.
              a: (
                <Link
                  href="/settings/calendars"
                  target="_blank"
                  className="text-foreground underline"
                />
              ),
            }}
          />
        </p>
      ) : null}
    </>
  );
}
