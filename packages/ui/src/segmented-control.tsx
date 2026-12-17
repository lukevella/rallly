"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { cn } from "./lib/utils";
import {
  SelectionIndicator,
  segmentRadiusClassName,
} from "./selection-indicator";

/**
 * Pick one of a few values, shown as a row of joined options. A radio group
 * underneath, so assistive tech announces "radio button, 1 of 2, checked".
 */
function SegmentedControl({
  className,
  children,
  ...props
}: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="segmented-control"
      className={cn(
        // A recessed track with the selection floating above it. Tabs use
        // the same treatment, so the two read as one family.
        "relative inline-flex h-9 shrink-0 items-center justify-center gap-0.5 rounded-control border border-input bg-muted p-0.5 dark:bg-gray-900",
        className,
      )}
      {...props}
    >
      <SelectionIndicator
        selector="[data-slot=segmented-control-item][data-checked]"
        attributes={["data-checked"]}
      />
      {children}
    </RadioGroupPrimitive>
  );
}

function SegmentedControlItem({
  className,
  ...props
}: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="segmented-control-item"
      className={cn(
        "relative inline-flex h-full cursor-pointer touch-manipulation select-none items-center justify-center text-muted-foreground transition-colors duration-200 [-webkit-tap-highlight-color:transparent] before:absolute before:inset-x-0 before:-inset-y-1 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring data-checked:text-foreground",
        segmentRadiusClassName,
        "[:not([data-indicator])>&]:data-checked:bg-card [:not([data-indicator])>&]:data-checked:shadow-xs dark:[:not([data-indicator])>&]:data-checked:bg-gray-800",
        className,
      )}
      {...props}
    />
  );
}

export { SegmentedControl, SegmentedControlItem };
