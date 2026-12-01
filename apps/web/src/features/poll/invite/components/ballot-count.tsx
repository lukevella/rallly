"use client";

import { cn } from "@rallly/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import { UserRoundIcon } from "lucide-react";
import * as React from "react";
import { Trans } from "@/i18n/client";

const digits = Array.from({ length: 10 }, (_, digit) => digit);

/**
 * The count as columns of digits that roll to a new value. A CSS transition
 * rather than the animated ticker: there is one on every row, so it holds no
 * layers and runs no script while it rests.
 */
function RollingCount({ value }: { value: number }) {
  // Keyed by place value, so the ones keep rolling when the count gains a digit.
  const chars = String(value).split("");
  const places = chars.map((char, index) => ({
    digit: Number(char),
    place: chars.length - 1 - index,
  }));
  return (
    <span aria-hidden="true" className="inline tabular-nums">
      {places.map(({ digit: shown, place }) => (
        <span
          key={place}
          className="relative inline-block h-[1em] w-[1ch] overflow-hidden align-[-0.125em]"
        >
          <span
            className="absolute inset-x-0 top-0 flex flex-col items-center transition-transform duration-300 ease-out-ui motion-reduce:transition-none"
            style={{ transform: `translateY(-${shown}em)` }}
          >
            {digits.map((digit) => (
              <span
                key={digit}
                className="block h-[1em] text-center leading-[1em]"
              >
                {digit}
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * The viewer's unsaved change to the count. Stays mounted so it can grow in
 * and shrink away, keeping the last change on screen while it leaves.
 */
function PendingChange({ value }: { value: number }) {
  const [shown, setShown] = React.useState(value);
  if (value !== 0 && value !== shown) setShown(value);
  const visible = value !== 0;
  return (
    // Offsets the row's gap so it takes no room while hidden. As tall as the
    // digits, with the change at their top like a superscript.
    <span
      aria-hidden="true"
      className={cn(
        "-ml-1 grid h-[1em] items-start transition-[grid-template-columns] duration-200 ease-out-ui motion-reduce:transition-none",
        visible ? "grid-cols-[1fr]" : "grid-cols-[0fr]",
      )}
    >
      <span className="overflow-hidden">
        <span
          className={cn(
            "block pl-0.5 text-[10px] text-muted-foreground leading-none transition-[opacity,transform] duration-200 ease-out-ui motion-reduce:transition-none",
            visible ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
          )}
        >
          {shown > 0 ? `+${shown}` : shown < 0 ? `−${-shown}` : null}
        </span>
      </span>
    </span>
  );
}

/**
 * How many people can make an option, from saved answers, read out with the
 * viewer's unsaved change. With `breakdown` it
 * is a button that opens who answered what in a popover.
 */
export function BallotCount({
  value,
  pending = 0,
  breakdown,
  onBreakdownOpen,
}: {
  value: number;
  /** How the viewer's unsaved answer would change the count: -1, 0 or 1. */
  pending?: number;
  breakdown?: React.ReactNode;
  onBreakdownOpen?: () => void;
}) {
  // Whether a click holds the breakdown open. Base UI lets a click close one
  // that hover opened once 500ms have passed, so a click after reading it
  // would shut it; here the click pins it instead, and leaving no longer closes it.
  const pinnedRef = React.useRef(false);
  const content = (
    <>
      <UserRoundIcon className="size-3.5" aria-hidden="true" />
      {/* Rolls to the new count as an answer changes it. Hidden whole, with the
          ticker's own reading of the number: the sentence below says it. */}
      <RollingCount value={value} />
      <PendingChange value={pending} />
    </>
  );
  const className =
    "flex items-center justify-end gap-1 text-muted-foreground text-xs tabular-nums";

  if (breakdown) {
    return (
      <Popover
        onOpenChange={(open, details) => {
          if (open) {
            pinnedRef.current = details.reason !== "trigger-hover";
            onBreakdownOpen?.();
            return;
          }
          if (!pinnedRef.current && details.reason === "trigger-press") {
            pinnedRef.current = true;
            details.cancel();
          } else if (pinnedRef.current && details.reason === "trigger-hover") {
            details.cancel();
          }
        }}
      >
        <PopoverTrigger
          data-testid="ballot-tally"
          openOnHover
          render={<button type="button" />}
          className={cn(
            className,
            // Inset by the same 3px from the row's top, bottom and right edges, with
            // the radius that keeps it concentric with the row's corners. No
            // backdrop blur: one per row in a scrolling list makes every
            // floating layer on the page flicker as it scrolls.
            "relative z-10 -my-1.5 -mr-2.75 h-10.5 cursor-pointer rounded-control border border-foreground/10 bg-background/50 px-2.5 shadow-xs transition-colors hover:border-foreground/20 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-popup-open:border-foreground/20 data-popup-open:bg-accent data-popup-open:text-foreground lg:[@media(pointer:fine)]:h-8",
          )}
        >
          {content}
          <span className="sr-only">
            {pending === 0 ? (
              <Trans
                i18nKey="ballotShowBreakdown"
                defaults="{count} available, show who answered"
                values={{ count: value }}
              />
            ) : (
              <Trans
                i18nKey="ballotShowBreakdownPending"
                defaults="{count} available, {change, select, add {1 more with your answer} other {1 fewer with your answer}}, show who answered"
                values={{
                  count: value,
                  change: pending > 0 ? "add" : "remove",
                }}
              />
            )}
          </span>
        </PopoverTrigger>
        {/* React events cross the portal: keep clicks in here from reaching the
            row, which would change the vote. */}
        <PopoverContent
          align="end"
          className="w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
          onClick={(event) => event.stopPropagation()}
        >
          {breakdown}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <span data-testid="ballot-tally" className={className}>
      {content}
      <span className="sr-only">
        {pending === 0 ? (
          <Trans
            i18nKey="ballotAvailableCount"
            defaults="{count} available"
            values={{ count: value }}
          />
        ) : (
          <Trans
            i18nKey="ballotAvailableCountPending"
            defaults="{count} available, {change, select, add {1 more with your answer} other {1 fewer with your answer}}"
            values={{ count: value, change: pending > 0 ? "add" : "remove" }}
          />
        )}
      </span>
    </span>
  );
}
