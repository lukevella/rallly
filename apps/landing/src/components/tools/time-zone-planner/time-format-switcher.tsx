"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@rallly/ui/segmented-control";
import type { TimeFormat } from "./state";

export type TimeFormatLabels = {
  timeFormat: string;
  timeFormat12h: string;
  timeFormat24h: string;
};

export function TimeFormatSwitcher({
  value,
  labels,
  onChange,
}: {
  /** Null until the visitor's format is known, so neither option is selected */
  value: TimeFormat | null;
  labels: TimeFormatLabels;
  onChange: (format: TimeFormat) => void;
}) {
  return (
    <SegmentedControl
      aria-label={labels.timeFormat}
      value={value}
      onValueChange={(next) => onChange(next === "24h" ? "24h" : "12h")}
      className="h-7"
    >
      <SegmentedControlItem value="12h" className="px-2 text-xs">
        {labels.timeFormat12h}
      </SegmentedControlItem>
      <SegmentedControlItem value="24h" className="px-2 text-xs">
        {labels.timeFormat24h}
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
