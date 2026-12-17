"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import * as React from "react";

import { cn } from "./lib/utils";

/**
 * Pick one of a few values, shown as a row of joined options. A radio group
 * underneath, so assistive tech announces "radio button, 1 of 2, checked".
 *
 * The selection is one indicator that slides to the checked item rather than
 * a background on each item, so a change reads as movement instead of two
 * crossfading states. It is a CSS transition, so a change mid-slide
 * retargets from where it is.
 */
function SegmentedControl({
  className,
  children,
  ref,
  ...props
}: RadioGroupPrimitive.Props) {
  const groupRef = React.useRef<HTMLDivElement>(null);
  const indicatorRef = React.useRef<HTMLSpanElement>(null);

  React.useLayoutEffect(() => {
    const group = groupRef.current;
    const indicator = indicatorRef.current;
    if (!group || !indicator) {
      return;
    }

    const place = () => {
      const checked = group.querySelector<HTMLElement>(
        "[data-slot=segmented-control-item][data-checked]",
      );
      if (!checked) {
        indicator.style.opacity = "0";
        return;
      }
      indicator.style.width = `${checked.offsetWidth}px`;
      indicator.style.transform = `translateX(${checked.offsetLeft}px)`;
      indicator.style.opacity = "1";
    };

    // First placement and resizes snap; only value changes slide.
    const snap = () => {
      delete indicator.dataset.ready;
      place();
      group.dataset.indicator = "";
      requestAnimationFrame(() => {
        indicator.dataset.ready = "";
      });
    };

    snap();

    // Watching the DOM rather than `value` also covers uncontrolled groups.
    const checks = new MutationObserver(place);
    checks.observe(group, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-checked"],
    });

    const resizes = new ResizeObserver(snap);
    resizes.observe(group);

    return () => {
      checks.disconnect();
      resizes.disconnect();
    };
  }, []);

  return (
    <RadioGroupPrimitive
      ref={(node: HTMLDivElement | null) => {
        groupRef.current = node;
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      }}
      data-slot="segmented-control"
      className={cn(
        // A recessed track with the selection floating above it. Tabs use
        // the same treatment, so the two read as one family. Items and the
        // indicator sit 3px in (1px border + 2px padding), so their radius
        // is the track's minus 3px and the corners stay concentric.
        "relative inline-flex h-9 shrink-0 items-center justify-center gap-0.5 rounded-control border border-input bg-muted p-0.5 dark:bg-gray-900",
        className,
      )}
      {...props}
    >
      <span
        ref={indicatorRef}
        aria-hidden="true"
        data-slot="segmented-control-indicator"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-[max(0px,calc(var(--control-radius)-3px))] bg-card opacity-0 shadow-xs data-ready:transition-[transform,width] data-ready:duration-200 data-ready:ease-out-ui motion-reduce:transition-none dark:bg-gray-800"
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
        "relative inline-flex h-full cursor-pointer touch-manipulation select-none items-center justify-center rounded-[max(0px,calc(var(--control-radius)-3px))] text-muted-foreground transition-colors duration-200 [-webkit-tap-highlight-color:transparent] before:absolute before:inset-x-0 before:-inset-y-1 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring data-checked:text-foreground",
        // Until the sliding indicator has measured itself (before
        // hydration), the checked item paints its own background so the
        // selection still shows.
        "[[data-slot=segmented-control]:not([data-indicator])_&]:data-checked:bg-card [[data-slot=segmented-control]:not([data-indicator])_&]:data-checked:shadow-xs dark:[[data-slot=segmented-control]:not([data-indicator])_&]:data-checked:bg-gray-800",
        className,
      )}
      {...props}
    />
  );
}

export { SegmentedControl, SegmentedControlItem };
