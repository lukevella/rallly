"use client";

import { Time } from "@internationalized/date";
import * as React from "react";
import {
  DateInput,
  DateSegment,
  TimeField,
  useLocale,
} from "react-aria-components";

import { isBidiIsolate, segmentClassName } from "./date-field-styles";
import { cn } from "./lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

export type TimeInputHourCycle = 12 | 24;
export type DayPeriod = "am" | "pm";

/** Parses a 24-hour `HH:mm` (or `HH:mm:ss`) string; anything else is `null`. */
export function parseTimeString(value: string | null | undefined) {
  const match = value ? /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value) : null;
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/** Formats a time as a 24-hour `HH:mm` string. */
export function formatTimeString({
  hour,
  minute,
}: {
  hour: number;
  minute: number;
}) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function getDayPeriod(hour: number): DayPeriod {
  return hour < 12 ? "am" : "pm";
}

/** Moves an hour (0–23) into the given half of the day, keeping its 12-hour reading. */
export function setDayPeriod(hour: number, period: DayPeriod) {
  return (hour % 12) + (period === "pm" ? 12 : 0);
}

/** The locale's own names for AM and PM ("a.m.", "午前", …). */
function useDayPeriodLabels() {
  const { locale } = useLocale();
  return React.useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      hourCycle: "h12",
      timeZone: "UTC",
    });
    const labelAt = (hour: number) =>
      format
        .formatToParts(Date.UTC(2000, 0, 1, hour))
        .find((part) => part.type === "dayPeriod")?.value ?? "";
    return {
      am: labelAt(9) || "AM",
      pm: labelAt(15) || "PM",
    } satisfies Record<DayPeriod, string>;
  }, [locale]);
}

const focusSegment = (root: HTMLElement | null, type: string) => {
  root?.querySelector<HTMLElement>(`[data-type="${type}"][tabindex]`)?.focus();
};

export type TimeInputProps = {
  /** 24-hour `HH:mm`, or `null` for an empty field. */
  value: string | null;
  /** Called with a 24-hour `HH:mm` once hour and minute are both filled. */
  onChange?: (value: string) => void;
  hourCycle?: TimeInputHourCycle;
  isDisabled?: boolean;
  isInvalid?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

/**
 * A typed time input. Hours and minutes are separate spinbuttons: type digits
 * to fill them, ArrowUp/ArrowDown to step, PageUp/PageDown to jump (2 h,
 * 15 min) and ArrowLeft/ArrowRight to move between them. In 12-hour mode the
 * day period is a select next to the minutes: ArrowUp/ArrowDown toggle it,
 * and "a" or "p" sets it from anywhere in the field.
 */
function TimeInput({
  value,
  onChange,
  hourCycle = 24,
  isDisabled,
  isInvalid,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: TimeInputProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const dayPeriodLabels = useDayPeriodLabels();
  const { direction } = useLocale();
  const is12Hour = hourCycle === 12;
  const periodLabel = `${dayPeriodLabels.am}/${dayPeriodLabels.pm}`;

  const parsed = parseTimeString(value);
  const timeValue = parsed ? new Time(parsed.hour, parsed.minute) : null;
  const period = parsed ? getDayPeriod(parsed.hour) : null;

  const changePeriod = (next: DayPeriod) => {
    if (!parsed || next === period) {
      return;
    }
    onChange?.(
      formatTimeString({
        hour: setDayPeriod(parsed.hour, next),
        minute: parsed.minute,
      }),
    );
  };

  // Segments step with the reading direction, so the day period does too.
  const nextKey = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
  const previousKey = direction === "rtl" ? "ArrowRight" : "ArrowLeft";

  // Capture phase, so these run before the segment's own key handling.
  const handleKeyDownCapture = (event: React.KeyboardEvent) => {
    if (!is12Hour || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "a" || key === "p") {
      // "a" or "p" sets the day period from any part of the field.
      event.preventDefault();
      event.stopPropagation();
      changePeriod(key === "a" ? "am" : "pm");
    } else if (
      event.key === nextKey &&
      (event.target as HTMLElement).dataset.type === "minute"
    ) {
      // The day period is its own control, so step into it from the minutes
      // the way the segments step between each other.
      event.preventDefault();
      event.stopPropagation();
      triggerRef.current?.focus();
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own border and legend styling; the group role is what screen readers need here.
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onKeyDownCapture={handleKeyDownCapture}
      data-invalid={isInvalid || undefined}
      data-disabled={isDisabled || undefined}
      className={cn(
        "inline-flex h-9 min-w-0 items-center rounded-control border border-input bg-white pr-1 pl-2 text-sm transition-colors dark:bg-input/30",
        "focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        "data-[invalid]:border-destructive data-[invalid]:ring-3 data-[invalid]:ring-destructive/20 dark:data-[invalid]:ring-destructive/40",
        "data-[disabled]:opacity-50",
        !is12Hour && "pr-2",
        className,
      )}
    >
      <TimeField
        value={timeValue}
        onChange={(next) => {
          if (next) {
            onChange?.(formatTimeString(next));
          }
        }}
        hourCycle={hourCycle}
        granularity="minute"
        shouldForceLeadingZeros
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
      >
        <DateInput className="flex items-center outline-none">
          {(segment) =>
            // The day period is the select below, so its segment and the
            // space that separates it are dropped from the field.
            is12Hour &&
            (segment.type === "dayPeriod" ||
              (segment.type === "literal" && segment.text.trim() === "")) ? (
              <React.Fragment />
            ) : (
              <DateSegment
                segment={segment}
                className={cn(
                  segmentClassName,
                  "tabular-nums",
                  isBidiIsolate(segment.text) && "px-0",
                )}
              />
            )
          }
        </DateInput>
      </TimeField>
      {is12Hour ? (
        <Select
          value={period}
          onValueChange={(next) => {
            if (next) {
              changePeriod(next);
            }
          }}
          disabled={isDisabled || !parsed}
        >
          <SelectTrigger
            ref={triggerRef}
            aria-label={[ariaLabel, periodLabel].filter(Boolean).join(", ")}
            className="ml-1 h-7 gap-x-1 border-0 bg-transparent px-1.5 shadow-none backdrop-blur-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-0 data-popup-open:bg-accent dark:bg-transparent"
            onKeyDown={(event) => {
              if (
                parsed &&
                (event.key === "ArrowUp" || event.key === "ArrowDown")
              ) {
                // Step like the hour and minute segments instead of opening
                // the list; Enter, Space or a click still open it.
                event.preventDefault();
                event.preventBaseUIHandler();
                changePeriod(period === "am" ? "pm" : "am");
              } else if (event.key === previousKey) {
                event.preventDefault();
                event.preventBaseUIHandler();
                focusSegment(rootRef.current, "minute");
              }
            }}
          >
            <SelectValue>
              {(selected: DayPeriod | null) =>
                dayPeriodLabels[selected ?? "am"]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="am">{dayPeriodLabels.am}</SelectItem>
            <SelectItem value="pm">{dayPeriodLabels.pm}</SelectItem>
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

export { TimeInput };
