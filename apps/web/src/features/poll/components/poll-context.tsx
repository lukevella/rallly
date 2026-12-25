import type { TimeFormat } from "@rallly/database";
import {
  formatDateParts,
  formatDateTime,
  formatDuration,
} from "@/lib/datetime/format";
import type {
  ParsedDateOption,
  ParsedTimeSlotOption,
} from "@/lib/utils/date-time-utils";

type OptionsContextValue =
  | {
      pollType: "date";
      options: ParsedDateOption[];
    }
  | {
      pollType: "timeSlot";
      options: ParsedTimeSlotOption[];
    };

export function createOptionsContextValue({
  pollOptions,
  pollTimeZone,
  locale,
  timeZone,
  timeFormat,
}: {
  pollOptions: { id: string; startTime: Date; duration: number }[];
  /**
   * The poll's zone: set means options are fixed instants shown in the
   * viewer's zone; null means floating times shown as stored.
   */
  pollTimeZone: string | null;
  locale: string;
  /** The viewer's zone; undefined falls back to the system zone. */
  timeZone?: string;
  timeFormat?: TimeFormat;
}): OptionsContextValue {
  if (pollOptions.length === 0) {
    return {
      pollType: "date",
      options: [],
    };
  }
  if (pollOptions[0].duration > 0) {
    // Floating times are stored as UTC wall times, so reading them in UTC
    // shows them unshifted.
    const displayTimeZone = pollTimeZone ? timeZone : "UTC";
    return {
      pollType: "timeSlot",
      options: pollOptions.map((option) => {
        const endTime = new Date(
          option.startTime.getTime() + option.duration * 60_000,
        );
        const parts = formatDateParts(option.startTime, {
          locale,
          timeZone: displayTimeZone,
        });

        return {
          optionId: option.id,
          type: "timeSlot",
          startTime: formatDateTime(option.startTime, {
            preset: "time",
            locale,
            timeFormat,
            timeZone: displayTimeZone,
          }),
          endTime: formatDateTime(endTime, {
            preset: "time",
            locale,
            timeFormat,
            timeZone: displayTimeZone,
          }),
          duration: formatDuration(option.duration, locale),
          month: parts.month,
          day: parts.day,
          dow: parts.weekday,
          year: parts.year,
        } satisfies ParsedTimeSlotOption;
      }),
    };
  } else {
    return {
      pollType: "date",
      options: pollOptions.map((option) => {
        // All-day options are floating dates: always read them in UTC so the
        // calendar date is identical for every viewer, regardless of timezone.
        const parts = formatDateParts(option.startTime, {
          locale,
          timeZone: "UTC",
        });

        return {
          optionId: option.id,
          type: "date",
          month: parts.month,
          day: parts.day,
          dow: parts.weekday,
          year: parts.year,
        } satisfies ParsedDateOption;
      }),
    };
  }
}
