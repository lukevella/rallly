"use client";

import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { XIcon } from "lucide-react";
import type { City } from "./cities";
import {
  formatUtcOffset,
  getOffsetMinutes,
  getRowCells,
  isWithinWorkingHours,
} from "./time";

function cellTone(hour: number) {
  if (hour >= 9 && hour < 17) {
    return "bg-gray-200";
  }
  if (hour >= 7 && hour < 22) {
    return "bg-gray-100";
  }
  return "bg-gray-50";
}

export function PlannerRow({
  city,
  name,
  locale,
  dayStart,
  dayEnd,
  slotStart,
  slotEnd,
  durationMinutes,
  labels,
  onNameChange,
  onRemove,
}: {
  city: City;
  name?: string;
  locale: string;
  dayStart: Date;
  dayEnd: Date;
  slotStart: Date;
  slotEnd: Date;
  durationMinutes: number;
  labels: { personName: string; removeCity: string; to: string };
  onNameChange: (name: string) => void;
  onRemove?: () => void;
}) {
  const dayLength = (dayEnd.getTime() - dayStart.getTime()) / 60_000;
  const cells = getRowCells(city.timeZone, dayStart, dayEnd);
  const offset = formatUtcOffset(getOffsetMinutes(city.timeZone, slotStart));
  const works = isWithinWorkingHours(city.timeZone, slotStart, durationMinutes);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: city.timeZone,
  });
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: city.timeZone,
  });
  const selectionLeft =
    ((slotStart.getTime() - dayStart.getTime()) / 60_000 / dayLength) * 100;
  const selectionWidth = (durationMinutes / dayLength) * 100;

  return (
    <div className="group/row">
      <div className="mb-2 flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate font-medium text-gray-800">
              {city.name}
            </span>
            {onRemove ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={labels.removeCity}
                onClick={onRemove}
                className="text-gray-400 opacity-100 sm:opacity-0 sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100"
              >
                <XIcon />
              </Button>
            ) : null}
          </div>
          <div className="flex items-center text-gray-500 text-sm">
            <input
              {...passwordManagerIgnoreProps}
              type="text"
              value={name ?? ""}
              maxLength={40}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={labels.personName}
              aria-label={`${labels.personName} (${city.name})`}
              className="field-sizing-content min-w-[2ch] max-w-40 rounded-sm bg-transparent outline-none placeholder:text-gray-400 focus-visible:ring-2 focus-visible:ring-primary/30"
            />
            <span aria-hidden="true" className="px-1.5">
              ·
            </span>
            <span className="tabular-nums">{offset}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 self-center rounded-full",
              works ? "bg-primary" : "bg-amber-400",
            )}
          />
          <span className="font-medium text-gray-800 text-xl tabular-nums tracking-tight sm:text-3xl">
            {time.format(slotStart)}
          </span>
          <span className="text-gray-500 text-xs tabular-nums sm:text-sm">
            {labels.to} {time.format(slotEnd)}{" "}
            <span className="hidden sm:inline">
              {weekday.format(slotStart)}
            </span>
          </span>
        </div>
      </div>
      <div className="relative h-10 overflow-hidden rounded-md">
        {cells.map((cell) => (
          <div
            key={cell.offsetMinutes}
            className="absolute inset-y-0 px-px"
            style={{
              left: `${(cell.offsetMinutes / dayLength) * 100}%`,
              width: `${(60 / dayLength) * 100}%`,
            }}
          >
            <div
              className={cn(
                "flex h-full items-end rounded-sm px-0.5 pb-0.5",
                cellTone(cell.hour),
              )}
            >
              {cell.hour % 3 === 0 ? (
                <span className="hidden text-[10px] text-gray-500 tabular-nums leading-none sm:inline">
                  {String(cell.hour).padStart(2, "0")}
                </span>
              ) : null}
            </div>
          </div>
        ))}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 rounded-md bg-primary/10 ring-2 ring-primary ring-inset"
          style={{ left: `${selectionLeft}%`, width: `${selectionWidth}%` }}
        />
      </div>
    </div>
  );
}
