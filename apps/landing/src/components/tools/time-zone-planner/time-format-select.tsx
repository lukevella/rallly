"use client";

import { cn } from "@rallly/ui";
import { ChevronDownIcon } from "lucide-react";
import type { TimeFormat } from "./state";

export type TimeFormatLabels = {
  timeFormat: string;
  timeFormat12h: string;
  timeFormat24h: string;
};

export function TimeFormatSelect({
  value,
  labels,
  className,
  onChange,
}: {
  value: TimeFormat;
  labels: TimeFormatLabels;
  className?: string;
  onChange: (format: TimeFormat) => void;
}) {
  return (
    <div className="relative inline-flex">
      <select
        aria-label={labels.timeFormat}
        value={value}
        onChange={(e) => onChange(e.target.value === "24h" ? "24h" : "12h")}
        className={cn(
          className,
          "cursor-pointer appearance-none pr-8 outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        )}
      >
        <option value="12h">{labels.timeFormat12h}</option>
        <option value="24h">{labels.timeFormat24h}</option>
      </select>
      <ChevronDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
      />
    </div>
  );
}
