"use client";

import {
  TimeInput as TimeInputPrimitive,
  TimeInputSegment,
} from "@ui-sdk/react/time-input";
import * as React from "react";

import { cn } from "./lib/utils";

export type TimeInputHourCycle = 12 | 24;

export type TimeInputProps = {
  /** 24-hour `HH:mm`, or `null` for an empty field. */
  value: string | null;
  /** Called with a 24-hour `HH:mm` once every segment is filled. */
  onChange?: (value: string) => void;
  hourCycle?: TimeInputHourCycle;
  /** The language whose clock and AM/PM names it shows. Defaults to the page's. */
  locale?: string;
  isDisabled?: boolean;
  isInvalid?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

/**
 * A typed time input. Hour, minute and, on a 12-hour clock, AM/PM are
 * segments: type digits to fill them, A or P to set the day period,
 * ArrowUp/ArrowDown to step and ArrowLeft/ArrowRight to move between them.
 */
function TimeInput({
  value,
  onChange,
  hourCycle = 24,
  locale,
  isDisabled,
  isInvalid,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: TimeInputProps) {
  // onChange only reports complete times, so the caller's value never becomes
  // null while someone clears a segment. Show the field as empty until they
  // complete it again or the caller's value changes.
  const [isCleared, setIsCleared] = React.useState(false);
  // The primitive keeps the fields of a partial edit. A reset to null or a new
  // hour cycle must discard them, so either one remounts it.
  const [resetCount, setResetCount] = React.useState(0);
  const [previous, setPrevious] = React.useState({ value, hourCycle });
  if (value !== previous.value || hourCycle !== previous.hourCycle) {
    setPrevious({ value, hourCycle });
    setIsCleared(false);
    if (value === null || hourCycle !== previous.hourCycle) {
      setResetCount((count) => count + 1);
    }
  }

  return (
    <TimeInputPrimitive
      key={resetCount}
      value={isCleared ? null : value}
      onValueChange={(next) => {
        setIsCleared(next === null);
        if (next) {
          onChange?.(next.slice(0, 5));
        }
      }}
      hourCycle={hourCycle}
      granularity="minute"
      locale={locale}
      disabled={isDisabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-invalid={isInvalid || undefined}
      data-invalid={isInvalid || undefined}
      className={cn(
        "inline-flex h-9 min-w-0 cursor-text items-center rounded-control border border-input bg-white px-2 text-sm tabular-nums transition-colors dark:bg-input/30",
        "has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
        "data-[invalid]:border-destructive data-[invalid]:ring-3 data-[invalid]:ring-destructive/20 dark:data-[invalid]:ring-destructive/40",
        "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        // The segments render themselves, so they are styled from the root.
        "[&_[data-slot=time-input-segment]]:outline-none",
        "[&_[data-slot=time-input-segment][data-type=literal]]:whitespace-pre [&_[data-slot=time-input-segment][data-type=literal]]:text-muted-foreground",
        "[&_[data-slot=time-input-segment]:not([data-type=literal])]:h-6 [&_[data-slot=time-input-segment]:not([data-type=literal])]:w-[calc(2ch+4px)] [&_[data-slot=time-input-segment]:not([data-type=literal])]:rounded-sm [&_[data-slot=time-input-segment]:not([data-type=literal])]:bg-transparent [&_[data-slot=time-input-segment]:not([data-type=literal])]:px-0.5 [&_[data-slot=time-input-segment]:not([data-type=literal])]:text-center [&_[data-slot=time-input-segment]:not([data-type=literal])]:caret-transparent",
        "[&_[data-slot=time-input-segment]]:selection:bg-transparent [&_[data-slot=time-input-segment]]:placeholder:text-muted-foreground",
        // accent is a translucent overlay, so the text stays `foreground`.
        "[&_[data-slot=time-input-segment]:not([data-type=literal]):focus]:bg-accent [&_[data-slot=time-input-segment]:not([data-type=literal]):focus]:text-foreground",
        // AM/PM names differ in length between locales ("AM", "a.m.", "午前").
        "[&_[data-slot=time-input-segment][data-type=dayPeriod]]:field-sizing-content [&_[data-slot=time-input-segment][data-type=dayPeriod]]:w-auto [&_[data-slot=time-input-segment][data-type=dayPeriod]]:min-w-[calc(2ch+4px)]",
        className,
      )}
    >
      {({ segments }) =>
        segments.map((segment) =>
          segment.editable ? (
            <TimeInputSegment
              key={segment.key}
              segment={segment}
              aria-invalid={isInvalid || undefined}
            />
          ) : (
            <TimeInputSegment key={segment.key} segment={segment} />
          ),
        )
      }
    </TimeInputPrimitive>
  );
}

export { TimeInput };
