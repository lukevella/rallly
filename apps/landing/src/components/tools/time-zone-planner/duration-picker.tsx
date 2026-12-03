"use client";

import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import * as React from "react";
import type { DurationUnit } from "./state";
import {
  durations,
  MAX_DURATION,
  MIN_DURATION,
  splitDuration,
  toDurationMinutes,
} from "./state";

export type DurationLabels = {
  duration: string;
  customDuration: string;
  customDurationMinutes: string;
  customDurationHours: string;
  customDurationUnit: string;
  duration30: string;
  duration45: string;
  duration60: string;
  duration90: string;
  duration120: string;
};

type Preset = (typeof durations)[number];

function isPreset(minutes: number): minutes is Preset {
  return (durations as readonly number[]).includes(minutes);
}

const itemClassName =
  "flex items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none";

export function DurationPicker({
  value,
  labels,
  className,
  onChange,
}: {
  value: number;
  labels: DurationLabels;
  className?: string;
  onChange: (minutes: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [customMode, setCustomMode] = React.useState(false);
  const isCustom = customMode || !isPreset(value);
  const presetLabels: Record<Preset, string> = {
    30: labels.duration30,
    45: labels.duration45,
    60: labels.duration60,
    90: labels.duration90,
    120: labels.duration120,
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={labels.duration}
          render={<Button variant="ghost" className={className} />}
        >
          {isCustom || !isPreset(value)
            ? labels.customDuration
            : presetLabels[value]}
          <ChevronDownIcon className="text-gray-500" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-44 gap-0.5 p-1">
          {durations.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                setCustomMode(false);
                onChange(minutes);
                setOpen(false);
              }}
              className={itemClassName}
            >
              {presetLabels[minutes]}
              {!isCustom && value === minutes ? (
                <CheckIcon className="size-4" />
              ) : null}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setCustomMode(true);
              setOpen(false);
            }}
            className={itemClassName}
          >
            {labels.customDuration}
            {isCustom ? <CheckIcon className="size-4" /> : null}
          </button>
        </PopoverContent>
      </Popover>
      {isCustom ? (
        <CustomDuration
          value={value}
          labels={labels}
          autoFocus={customMode}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function CustomDuration({
  value,
  labels,
  autoFocus,
  onChange,
}: {
  value: number;
  labels: DurationLabels;
  autoFocus: boolean;
  onChange: (minutes: number) => void;
}) {
  const initial = splitDuration(value);
  const [unit, setUnit] = React.useState<DurationUnit>(initial.unit);
  const [draft, setDraft] = React.useState(String(initial.amount));
  const inputRef = React.useRef<HTMLInputElement>(null);
  const valid = toDurationMinutes(Number(draft), unit) !== null;

  React.useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    }
  }, [autoFocus]);

  // Follow changes made elsewhere (a shared link) without fighting the draft
  const [syncedValue, setSyncedValue] = React.useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    if (toDurationMinutes(Number(draft), unit) !== value) {
      const next = splitDuration(value);
      setUnit(next.unit);
      setDraft(String(next.amount));
    }
  }

  return (
    <div
      className={cn(
        "inline-flex h-8 items-stretch rounded-full bg-gray-100 text-gray-700 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40",
        !valid && "ring-1 ring-amber-400",
      )}
    >
      <input
        {...passwordManagerIgnoreProps}
        ref={inputRef}
        type="number"
        inputMode="decimal"
        aria-label={labels.duration}
        aria-invalid={!valid}
        min={unit === "hours" ? MIN_DURATION / 60 : MIN_DURATION}
        max={unit === "hours" ? MAX_DURATION / 60 : MAX_DURATION}
        step={unit === "hours" ? 0.25 : 5}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const minutes = toDurationMinutes(Number(e.target.value), unit);
          if (minutes !== null) {
            onChange(minutes);
          }
        }}
        className="h-full w-14 rounded-l-full bg-transparent px-3 text-center tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <div className="relative h-full">
        <select
          aria-label={labels.customDurationUnit}
          value={unit}
          onChange={(e) => {
            const nextUnit = e.target.value as DurationUnit;
            // Keep the duration and show it in the new unit
            const amount =
              nextUnit === "hours"
                ? Math.round((value / 60) * 100) / 100
                : value;
            setUnit(nextUnit);
            setDraft(String(amount));
          }}
          className="h-full cursor-pointer appearance-none rounded-r-full bg-transparent pr-8 pl-3 outline-none"
        >
          <option value="minutes">{labels.customDurationMinutes}</option>
          <option value="hours">{labels.customDurationHours}</option>
        </select>
        <ChevronDownIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
        />
      </div>
    </div>
  );
}
