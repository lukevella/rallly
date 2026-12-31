"use client";

import * as React from "react";
import { isBusyDuring } from "@/features/calendars/busy-times/utils";
import { useBusyTimesInPeriods } from "@/features/calendars/client";
import { BusyTimesProblemAlert } from "@/features/calendars/components/busy-times-problem-alert";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import MonthCalendar from "./month-calendar/month-calendar";
import type { DateTimePickerProps, TimeOption } from "./types";
import { optionMonthPeriods, optionPeriod } from "./utils";

/** The month view, with the times when the organizer is busy marked. */
export function BusyMonthCalendar(props: DateTimePickerProps) {
  const { timeZone } = useDateTimeConfig();
  const viewerTimeZone = timeZone ?? getBrowserTimeZone();
  // A floating poll has no zone and uses the viewer's, as in the week view.
  const clockTimeZone = props.timeZone ?? viewerTimeZone;
  const [now] = React.useState(() => new Date());

  // An edited poll can hold past options, where a conflict no longer matters.
  const isUpcoming = (option: TimeOption) =>
    optionPeriod(option, clockTimeZone).end > now;
  const { busyTimes, problem } = useBusyTimesInPeriods({
    periods: optionMonthPeriods(
      props.options.filter(
        (option): option is TimeOption =>
          option.type === "timeSlot" && isUpcoming(option),
      ),
      clockTimeZone,
    ),
    timeZone: viewerTimeZone,
  });

  return (
    <>
      {problem ? (
        <div className="border-b p-3">
          <BusyTimesProblemAlert problem={problem} />
        </div>
      ) : null}
      <MonthCalendar
        {...props}
        isBusy={(option) =>
          isUpcoming(option) &&
          isBusyDuring(busyTimes, optionPeriod(option, clockTimeZone))
        }
      />
    </>
  );
}
