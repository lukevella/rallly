"use client";

import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@rallly/ui/select";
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
  const focusCustomOnClose = React.useRef(false);
  const presetLabels: Record<Preset, string> = {
    30: labels.duration30,
    45: labels.duration45,
    60: labels.duration60,
    90: labels.duration90,
    120: labels.duration120,
  };
  const selected = isCustom ? CUSTOM : String(value);

  return (
    <>
      <Select<string>
        value={selected}
        onValueChange={(next) => {
          if (next === CUSTOM) {
            setCustomMode(true);
            focusCustomOnClose.current = true;
            return;
          }
          setCustomMode(false);
          onChange(Number(next));
        }}
        onOpenChangeComplete={(open) => {
          // The select hands focus back to its trigger on close; move it on once that is done
          if (!open && focusCustomOnClose.current) {
            focusCustomOnClose.current = false;
            inputRef.current?.focus({ preventScroll: true });
            inputRef.current?.select();
          }
        }}
      >
        <SelectTrigger className={cn("gap-1.5", className)}>
          <span className="sr-only">{labels.duration}: </span>
          {isCustom ? labels.customDuration : presetLabels[value as Preset]}
          <ChevronDownIcon className="text-gray-500" />
        </SelectTrigger>
        <SelectContent align="end">
          {durations.map((minutes) => (
            <SelectItem key={minutes} value={String(minutes)}>
              {presetLabels[minutes]}
            </SelectItem>
          ))}
          <SelectItem value={CUSTOM}>{labels.customDuration}</SelectItem>
        </SelectContent>
      </Select>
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
          className="h-full w-14 rounded-l-full bg-transparent px-3 text-center tabular-nums outline-none"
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
