"use client";

import * as React from "react";

import { cn } from "./lib/utils";

/**
 * Track radius minus the 3px inset (1px border + 2px padding) every
 * segmented track uses, so the inner corners stay concentric.
 */
export const segmentRadiusClassName =
  "rounded-[max(0px,calc(var(--control-radius)-3px))]";

/**
 * The selection highlight of a segmented track (SegmentedControl, TabsList,
 * filter links), shared so they move the same way. Render it as the track's
 * first child; the track must be `relative`.
 *
 * One element slides to whichever child matches `selector`, rather than each
 * item painting its own background, so a change reads as movement instead of
 * two crossfading states. A CSS transition on transform and size, so it
 * follows vertical lists too: a change mid-slide retargets from where it is.
 * First placement and resizes snap; the slide only runs under
 * prefers-reduced-motion: no-preference.
 *
 * Until it has measured itself (server render, pre-hydration) the track has
 * no data-indicator, so items should paint their own selected background
 * under the `[:not([data-indicator])>&]:` variant, written out in full so
 * Tailwind sees it.
 */
export function SelectionIndicator({
  selector,
  attributes,
  className,
}: {
  /** Matches the selected item among the track's children. */
  selector: string;
  /** Attributes whose change can move the selection. */
  attributes: string[];
  className?: string;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const attributeKey = attributes.join(",");

  React.useLayoutEffect(() => {
    const indicator = ref.current;
    const track = indicator?.parentElement;
    if (!indicator || !track) {
      return;
    }

    const place = () => {
      const selected = track.querySelector<HTMLElement>(`:scope > ${selector}`);
      if (!selected) {
        indicator.style.opacity = "0";
        return;
      }
      indicator.style.width = `${selected.offsetWidth}px`;
      indicator.style.height = `${selected.offsetHeight}px`;
      indicator.style.transform = `translate(${selected.offsetLeft}px, ${selected.offsetTop}px)`;
      indicator.style.opacity = "1";
    };

    const snap = () => {
      delete indicator.dataset.ready;
      place();
      track.dataset.indicator = "";
      requestAnimationFrame(() => {
        indicator.dataset.ready = "";
      });
    };

    snap();

    // Watching the DOM rather than a value prop covers controlled,
    // uncontrolled and optimistic selections alike.
    const changes = new MutationObserver(place);
    changes.observe(track, {
      subtree: true,
      attributes: true,
      attributeFilter: attributeKey.split(","),
    });

    const resizes = new ResizeObserver(snap);
    resizes.observe(track);

    return () => {
      changes.disconnect();
      resizes.disconnect();
      delete track.dataset.indicator;
    };
  }, [selector, attributeKey]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-slot="selection-indicator"
      className={cn(
        "pointer-events-none absolute top-0 left-0 bg-card opacity-0 shadow-xs motion-safe:data-ready:transition-[transform,width,height] motion-safe:data-ready:duration-200 motion-safe:data-ready:ease-out-ui dark:bg-gray-800",
        segmentRadiusClassName,
        className,
      )}
    />
  );
}
