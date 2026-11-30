import type * as React from "react";

import { cn } from "./lib/utils";

const width = (value: number) =>
  ({
    "--width": `${Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) * 100 : 0}%`,
  }) as React.CSSProperties;

/**
 * A progress bar whose fill can stack several segments end to end. Compose
 * the track, one fill and its segments:
 *
 *   <StackedProgress role="img" aria-label="…">
 *     <StackedProgressFill value={0.7}>
 *       <StackedProgressSegment value={0.6} className="bg-green-500" />
 *       <StackedProgressSegment className="grow bg-amber-400" />
 *     </StackedProgressFill>
 *   </StackedProgress>
 *
 * The track carries no role of its own: label it, or hide it when a nearby
 * control names the same numbers.
 */
function StackedProgress({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="stacked-progress"
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-foreground/10",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The filled share of the track, from 0 to 1. It is its own rounded box, so
 * its end is round wherever it stops rather than cut square by the track.
 */
function StackedProgressFill({
  value,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { value: number }) {
  return (
    <div
      data-slot="stacked-progress-fill"
      className={cn(
        "flex h-full w-(--width) overflow-hidden rounded-full",
        className,
      )}
      style={{ ...width(value), ...style }}
      {...props}
    />
  );
}

/**
 * One segment's share of the fill, from 0 to 1, with a faint diagonal stripe
 * over its colour. Omit `value` and add `grow` to take what is left.
 */
function StackedProgressSegment({
  value,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { value?: number }) {
  return (
    <div
      data-slot="stacked-progress-segment"
      className={cn(
        "h-full bg-[repeating-linear-gradient(-45deg,transparent_0_4px,rgb(255_255_255/0.2)_4px_6px)]",
        value !== undefined && "w-(--width)",
        className,
      )}
      style={value !== undefined ? { ...width(value), ...style } : style}
      {...props}
    />
  );
}

export { StackedProgress, StackedProgressFill, StackedProgressSegment };
