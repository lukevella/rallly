"use client";

import { useBusyTimes } from "@/features/calendars/client";
import { BusyTimesProblemAlert } from "@/features/calendars/components/busy-times-problem-alert";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import type { DateTimePickerProps } from "./types";
import WeekCalendar from "./week-calendar";
import { weekPeriod } from "./week-calendar-utils";

/** The week view, showing when the organizer's own calendars are busy. */
export function BusyWeekCalendar(props: DateTimePickerProps) {
  const { weekStart, timeZone } = useDateTimeConfig();
  const viewerTimeZone = timeZone ?? getBrowserTimeZone();
  const { busyTimes, problem } = useBusyTimes(
    weekPeriod(props.date ?? new Date(), {
      weekStart,
      viewerTimeZone,
      gridTimeZone: props.timeZone ?? viewerTimeZone,
    }),
  );
  return (
    <>
      {problem ? (
        <div className="border-b p-3">
          <BusyTimesProblemAlert problem={problem} />
        </div>
      ) : null}
      <WeekCalendar {...props} busyTimes={busyTimes} />
    </>
  );
}
