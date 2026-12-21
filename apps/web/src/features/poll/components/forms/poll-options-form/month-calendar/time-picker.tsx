"use client";

import { TimeInput } from "@rallly/ui/time-input";
import type * as React from "react";

import { useTranslation } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { Duration } from "@/lib/datetime/duration";
import { getLocaleDefaults } from "@/lib/datetime/locales";
import { wallTimeDiffInMinutes } from "@/lib/datetime/wall-time";
import { resolvePickedTime } from "../utils";

export interface TimePickerProps {
  /** Floating wall-clock time, YYYY-MM-DDTHH:mm:ss. */
  value: string;
  /**
   * The start time when this picks an end: the end lands within the 24 hours
   * after it.
   */
  after?: string;
  /** Show the slot's duration next to an end time. */
  showDuration?: boolean;
  /** The poll's zone; start times its clocks skip are refused. */
  timeZone?: string;
  className?: string;
  onChange?: (value: string) => void;
}

const TimePicker: React.FunctionComponent<TimePickerProps> = ({
  value,
  onChange,
  className,
  after,
  showDuration,
  timeZone,
}) => {
  const { locale, timeFormat } = useDateTimeConfig();
  const { t } = useTranslation();
  const hourCycle =
    (timeFormat ?? getLocaleDefaults(locale).timeFormat) === "hours12"
      ? 12
      : 24;

  return (
    <div className="flex items-center gap-2">
      <TimeInput
        className={className}
        aria-label={
          after
            ? t("endTime", { defaultValue: "End time" })
            : t("startTime", { defaultValue: "Start time" })
        }
        hourCycle={hourCycle}
        locale={locale}
        value={value.slice(11, 16)}
        onChange={(time) => {
          const picked = resolvePickedTime({ value, time, after, timeZone });
          // Same minute means nothing was edited, even if `value` was saved
          // without seconds and `picked` has them.
          if (picked && picked.slice(0, 16) !== value.slice(0, 16)) {
            onChange?.(picked);
          }
        }}
      />
      {after && showDuration ? (
        <Duration
          className="whitespace-nowrap text-muted-foreground text-xs"
          minutes={wallTimeDiffInMinutes(after, value)}
        />
      ) : null}
    </div>
  );
};

export default TimePicker;
