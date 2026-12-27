"use client";

import { Button } from "@rallly/ui/button";
import { Calendar } from "@rallly/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import * as React from "react";

import { useTranslation } from "@/i18n/client";
import { useDateTime, useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

export interface DateNavigationToolbarProps {
  label: string;
  /** The day the view is showing, as a local date, for the date picker. */
  date: Date;
  /** Today, as a local date, for the date picker. */
  today: Date;
  /** The first day the date picker offers, as a local date. */
  minDate: Date;
  /** Shows the view holding this local date. */
  onSelectDate: (date: Date) => void;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  /** False when today is already in view. */
  showToday?: boolean;
  /** False when there is nothing earlier to show or pick. */
  canGoBack?: boolean;
}

const DateNavigationToolbar: React.FunctionComponent<
  DateNavigationToolbarProps
> = ({
  label,
  date,
  today,
  minDate,
  onSelectDate,
  onPrevious,
  onToday,
  onNext,
  showToday = true,
  canGoBack = true,
}) => {
  const { t } = useTranslation();
  const { weekStart } = useDateTimeConfig();
  const { formatDateTime } = useDateTime();
  const [pickerOpen, setPickerOpen] = React.useState(false);

  return (
    <div className="flex w-full shrink-0 flex-wrap items-center gap-2 px-4 py-3">
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              className="-ml-2 gap-1.5 whitespace-nowrap px-2 font-medium text-base"
            />
          }
        >
          {label}
          <ChevronDownIcon className="size-4 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={date}
            defaultMonth={date}
            weekStartsOn={weekStart as 0 | 1 | 2 | 3 | 4 | 5 | 6}
            today={today}
            disabled={{ before: minDate }}
            formatters={{
              // The picker's dates are local midnights, so they're read in
              // the device's zone.
              formatCaption: (month) =>
                formatDateTime(month, "monthYear", {
                  timeZone: getBrowserTimeZone(),
                }),
              formatWeekdayName: (day) =>
                formatDateTime(day, "weekdayShort", {
                  timeZone: getBrowserTimeZone(),
                }),
            }}
            onSelect={(selected) => {
              if (selected) {
                onSelectDate(selected);
                setPickerOpen(false);
              }
            }}
          />
        </PopoverContent>
      </Popover>
      <div className="ml-auto flex items-center gap-2">
        {/* Always shown, disabled while today is in view. */}
        <Button type="button" disabled={!showToday} onClick={onToday}>
          {t("today", { defaultValue: "Today" })}
        </Button>
        <div className="flex items-center">
          <Button
            size="icon"
            type="button"
            className="rounded-r-none"
            disabled={!canGoBack}
            onClick={onPrevious}
          >
            <ChevronLeftIcon className="size-4" />
            <span className="sr-only">
              {t("previousWeek", { defaultValue: "Previous week" })}
            </span>
          </Button>
          <Button
            size="icon"
            type="button"
            className="-ml-px rounded-l-none"
            onClick={onNext}
          >
            <ChevronRightIcon className="size-4" />
            <span className="sr-only">
              {t("nextWeek", { defaultValue: "Next week" })}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
};

export default DateNavigationToolbar;
