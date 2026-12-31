"use client";

import { useNow } from "@rallly/ui/event-calendar";
import { useBusyTimesInPeriods } from "@/features/calendars/client";
import { BusyTimesProblemAlert } from "@/features/calendars/components/busy-times-problem-alert";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import MonthCalendar from "./month-calendar/month-calendar";
import type { DateTimePickerProps, TimeOption } from "./types";
import { conflictingCalendars, isUpcoming, optionMonthPeriods } from "./utils";

const getInstant = () => new Date();

/** The month view, with the times when the organizer is busy marked. */
export function BusyMonthCalendar(props: DateTimePickerProps) {
  const { timeZone } = useDateTimeConfig();
  const viewerTimeZone = timeZone ?? getBrowserTimeZone();
  // A floating poll has no zone and uses the viewer's, as in the week view.
  const clockTimeZone = props.timeZone ?? viewerTimeZone;
  const now = useNow(getInstant);
  const zones = { timeZone: props.timeZone, viewerTimeZone };
  const { busyTimes, problem } = useBusyTimesInPeriods({
    periods: optionMonthPeriods(
      props.options.filter(
        (option): option is TimeOption =>
          option.type === "timeSlot" && isUpcoming(option, { ...zones, now }),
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
        conflictsOf={(option) =>
          conflictingCalendars(option, { ...zones, busyTimes, now })
        }
      />
    </>
  );
}
