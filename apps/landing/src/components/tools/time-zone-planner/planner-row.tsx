"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { XIcon } from "lucide-react";
import type { City } from "./cities";
import { PendingText } from "./pending-text";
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
  locale,
  dayStart,
  dayEnd,
  slotStart,
  slotEnd,
  durationMinutes,
  hour12,
  highlight,
  dragging,
  ready,
  labels,
  onRemove,
}: {
  city: City;
  locale: string;
  dayStart: Date;
  dayEnd: Date;
  slotStart: Date;
  slotEnd: Date;
  durationMinutes: number;
  hour12: boolean;
  highlight: "default" | "success";
  dragging: boolean;
  /** False until the visitor's zone and link state apply; the server's values hold the space unseen */
  ready: boolean;
  labels: { removeCity: string; to: string };
  onRemove?: () => void;
}) {
  const dayLength = (dayEnd.getTime() - dayStart.getTime()) / 60_000;
  const cells = getRowCells(city.timeZone, dayStart, dayEnd);
  const offset = formatUtcOffset(getOffsetMinutes(city.timeZone, slotStart));
  const works = isWithinWorkingHours(city.timeZone, slotStart, durationMinutes);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hour12 ? "h12" : "h23",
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
            <PendingText
              ready={ready}
              className="truncate font-medium text-gray-800"
            >
              {city.name}
            </PendingText>
            {onRemove ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`${labels.removeCity} (${city.name})`}
                onClick={onRemove}
                className="text-gray-400 opacity-100 sm:opacity-0 sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100"
              >
                <XIcon />
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2 text-gray-500 text-sm tabular-nums">
            <PendingText ready={ready}>{offset}</PendingText>
          </div>
        </div>
        <div className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 self-center rounded-full",
              works ? "bg-green-600" : "bg-amber-400",
              !ready && "invisible",
            )}
          />
          <PendingText
            ready={ready}
            className="font-medium text-gray-800 text-xl tabular-nums tracking-tight sm:text-3xl"
          >
            {time.format(slotStart)}
          </PendingText>
          <PendingText
            ready={ready}
            className="text-gray-500 text-xs tabular-nums sm:text-sm"
          >
            {labels.to} {time.format(slotEnd)}{" "}
            <span className="hidden sm:inline">{weekday.format(slotEnd)}</span>
          </PendingText>
        </div>
      </div>
      <div
        data-track
        className={cn(
          "relative h-10 overflow-hidden rounded-md",
          dragging ? "cursor-grabbing" : "cursor-pointer",
        )}
      >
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
                <span
                  className={cn(
                    "hidden text-[10px] text-gray-500 tabular-nums leading-none sm:inline",
                    !ready && "invisible",
                  )}
                >
                  {hour12
                    ? cell.hour % 12 || 12
                    : String(cell.hour).padStart(2, "0")}
                </span>
              ) : null}
            </div>
          </div>
        ))}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 rounded-md ring-2 ring-inset",
            !ready && "invisible",
            highlight === "success"
              ? "bg-green-600/10 ring-green-600"
              : "bg-primary/10 ring-primary",
          )}
          style={{ left: `${selectionLeft}%`, width: `${selectionWidth}%` }}
        />
      </div>
    </div>
  );
}
