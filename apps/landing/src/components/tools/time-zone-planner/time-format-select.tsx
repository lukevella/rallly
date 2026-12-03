"use client";

import { cn } from "@rallly/ui";
import { ChevronsUpDownIcon } from "lucide-react";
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
          "cursor-pointer appearance-none pr-8 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        )}
      >
        <option value="12h">{labels.timeFormat12h}</option>
        <option value="24h">{labels.timeFormat24h}</option>
      </select>
      <ChevronsUpDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 opacity-50"
      />
    </div>
  );
}
