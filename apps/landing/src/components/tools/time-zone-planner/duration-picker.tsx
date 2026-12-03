"use client";

import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import * as React from "react";
import {
  durations,
  isValidDuration,
  MAX_DURATION,
  MIN_DURATION,
} from "./state";

export type DurationLabels = {
  duration: string;
  customDuration: string;
  customDurationMinutes: string;
  duration30: string;
  duration45: string;
  duration60: string;
  duration90: string;
  duration120: string;
};

export function DurationPicker({
  value,
  locale,
  labels,
  className,
  onChange,
}: {
  value: number;
  locale: string;
  labels: DurationLabels;
  className?: string;
  onChange: (minutes: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const inputId = React.useId();
  const presetLabels: Record<(typeof durations)[number], string> = {
    30: labels.duration30,
    45: labels.duration45,
    60: labels.duration60,
    90: labels.duration90,
    120: labels.duration120,
  };
  const isPreset = (durations as readonly number[]).includes(value);
  const [custom, setCustom] = React.useState(isPreset ? "" : String(value));

  const label = isPreset
    ? presetLabels[value as (typeof durations)[number]]
    : new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "minute",
        unitDisplay: "long",
      }).format(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={labels.duration}
        render={<Button variant="ghost" className={className} />}
      >
        {label}
        <ChevronDownIcon className="text-gray-500" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 gap-1 p-1">
        {durations.map((minutes) => (
          <button
            key={minutes}
            type="button"
            onClick={() => {
              onChange(minutes);
              setCustom("");
              setOpen(false);
            }}
            className="flex items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
          >
            {presetLabels[minutes]}
            {value === minutes ? <CheckIcon className="size-4" /> : null}
          </button>
        ))}
        <div className="mt-1 border-t px-2 pt-2 pb-1">
          <label
            htmlFor={inputId}
            className="mb-1.5 block text-gray-500 text-xs"
          >
            {labels.customDuration}
          </label>
          <div className="flex items-center gap-2">
            <input
              {...passwordManagerIgnoreProps}
              id={inputId}
              type="number"
              inputMode="numeric"
              min={MIN_DURATION}
              max={MAX_DURATION}
              step={5}
              value={custom}
              onChange={(e) => {
                setCustom(e.target.value);
                const minutes = Number(e.target.value);
                if (isValidDuration(minutes)) {
                  onChange(minutes);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && isValidDuration(Number(custom))) {
                  setOpen(false);
                }
              }}
              className={cn(
                "h-8 w-20 rounded-md border bg-white px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                custom &&
                  !isValidDuration(Number(custom)) &&
                  "border-amber-400",
              )}
            />
            <span className="text-gray-500 text-sm">
              {labels.customDurationMinutes}
            </span>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
