"use client";

import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { ChevronDownIcon } from "lucide-react";
import * as React from "react";
import type { DurationUnit } from "./state";
import {
  durations,
  parseAmount,
  splitDuration,
  toDurationMinutes,
} from "./state";

export type DurationLabels = {
  duration: string;
  customDuration: string;
  customDurationGroup: string;
  customDurationError: string;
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

const CUSTOM = "custom";

function isPreset(minutes: number): minutes is Preset {
  return (durations as readonly number[]).includes(minutes);
}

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
  const [customMode, setCustomMode] = React.useState(false);
  const isCustom = customMode || !isPreset(value);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [focusCustom, setFocusCustom] = React.useState(0);
  const presetLabels: Record<Preset, string> = {
    30: labels.duration30,
    45: labels.duration45,
    60: labels.duration60,
    90: labels.duration90,
    120: labels.duration120,
  };
  const selected = isCustom ? CUSTOM : String(value);

  React.useEffect(() => {
    if (focusCustom > 0) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    }
  }, [focusCustom]);

  return (
    <>
      <div className="relative inline-flex">
        <select
          aria-label={labels.duration}
          value={selected}
          onChange={(e) => {
            if (e.target.value === CUSTOM) {
              setCustomMode(true);
              setFocusCustom((n) => n + 1);
              return;
            }
            setCustomMode(false);
            onChange(Number(e.target.value));
          }}
          className={cn(
            className,
            "cursor-pointer appearance-none pr-8 outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
          )}
        >
          {durations.map((minutes) => (
            <option key={minutes} value={String(minutes)}>
              {presetLabels[minutes]}
            </option>
          ))}
          <option value={CUSTOM}>{labels.customDuration}</option>
        </select>
        <ChevronDownIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
        />
      </div>
      {isCustom ? (
        <CustomDuration
          value={value}
          labels={labels}
          inputRef={inputRef}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function CustomDuration({
  value,
  labels,
  inputRef,
  onChange,
}: {
  value: number;
  labels: DurationLabels;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onChange: (minutes: number) => void;
}) {
  const initial = splitDuration(value);
  const [unit, setUnit] = React.useState<DurationUnit>(initial.unit);
  const [draft, setDraft] = React.useState(String(initial.amount));
  const errorId = React.useId();
  const draftMinutes = (text: string, inUnit: DurationUnit) => {
    const amount = parseAmount(text);
    return amount === null ? null : toDurationMinutes(amount, inUnit);
  };
  const valid = draftMinutes(draft, unit) !== null;

  // Follow changes made elsewhere (a shared link) without fighting the draft
  const [syncedValue, setSyncedValue] = React.useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    if (draftMinutes(draft, unit) !== value) {
      const next = splitDuration(value);
      setUnit(next.unit);
      setDraft(String(next.amount));
    }
  }

  return (
    <div className="relative">
      <fieldset
        aria-label={labels.customDurationGroup}
        className={cn(
          "m-0 inline-flex h-8 min-w-0 items-stretch rounded-full border-0 bg-gray-100 p-0 text-gray-700 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40",
          !valid && "ring-2 ring-amber-700",
        )}
      >
        <input
          {...passwordManagerIgnoreProps}
          ref={inputRef}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={labels.duration}
          aria-invalid={!valid}
          aria-describedby={valid ? undefined : errorId}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            const minutes = draftMinutes(e.target.value, unit);
            if (minutes !== null) {
              onChange(minutes);
            }
          }}
          // Sized to its digits so the unit reads straight after the number
          style={{ width: `calc(${Math.max(draft.length, 1)}ch + 0.75rem)` }}
          className="h-full rounded-l-full bg-transparent pl-3 text-right tabular-nums outline-none"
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
            className="h-full cursor-pointer appearance-none rounded-r-full bg-transparent pr-8 pl-1 outline-none"
          >
            <option value="minutes">{labels.customDurationMinutes}</option>
            <option value="hours">{labels.customDurationHours}</option>
          </select>
          <ChevronDownIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
          />
        </div>
      </fieldset>
      {valid ? null : (
        <p
          id={errorId}
          className="absolute top-full right-0 mt-1 whitespace-nowrap text-amber-700 text-xs"
        >
          {labels.customDurationError}
        </p>
      )}
    </div>
  );
}
