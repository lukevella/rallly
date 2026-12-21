"use client";

import { cn } from "@rallly/ui";
import type { PopoverHandle } from "@rallly/ui/popover";
import {
  createPopoverHandle,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@rallly/ui/popover";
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
    <span
      aria-hidden="true"
      // A number: readable in session replays. Who answered is in the
      // breakdown popover, which stays masked.
      data-replay-unmask=""
      className="inline tabular-nums"
    >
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

/** One per ballot: every count opens the same popover, given its option. */
export type BallotBreakdownHandle = PopoverHandle<string>;

export const createBallotBreakdownHandle = () => createPopoverHandle<string>();

/**
 * How many people can make an option. With `breakdown` it is a button that
 * opens the ballot's popover of who answered what for that option.
 */
export function BallotCount({
  value,
  breakdown,
}: {
  value: number;
  /**
   * `outOfTabOrder` leaves the button to arrow keys and screen reader
   * navigation, for a row whose Tab stop is something else.
   */
  breakdown?: {
    handle: BallotBreakdownHandle;
    optionId: string;
    outOfTabOrder?: boolean;
  };
}) {
  const content = (
    <>
      <UserRoundIcon className="size-3.5" aria-hidden="true" />
      {/* Rolls to the new count as an answer changes it. Hidden whole, with the
          ticker's own reading of the number: the sentence below says it. */}
      <RollingCount value={value} />
    </>
  );
  const className =
    "flex items-center justify-end gap-1 text-muted-foreground text-xs tabular-nums";

  if (breakdown) {
    return (
      <PopoverTrigger
        handle={breakdown.handle}
        payload={breakdown.optionId}
        tabIndex={breakdown.outOfTabOrder ? -1 : undefined}
        data-testid="ballot-tally"
        openOnHover
        render={<button type="button" />}
        className={cn(
          className,
          // Inset by the same 3px from the row's top, bottom and right edges, with
          // the radius that keeps it concentric with the row's corners. No
          // backdrop blur: one per row in a scrolling list makes every
          // floating layer on the page flicker as it scrolls.
          "relative z-10 -my-1.5 -mr-2.75 h-10.5 cursor-pointer rounded-control border border-foreground/10 bg-background/50 px-2.5 shadow-xs transition-colors hover:border-foreground/20 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-popup-open:border-foreground/20 data-popup-open:bg-accent data-popup-open:text-foreground dark:bg-white/5 dark:data-popup-open:bg-accent dark:hover:bg-accent lg:[@media(pointer:fine)]:h-8",
        )}
      >
        {content}
        <span className="sr-only">
          <Trans
            ns="invite"
            i18nKey="ballotShowBreakdown"
            defaults="{count} available, show who answered"
            values={{ count: value }}
          />
        </span>
      </PopoverTrigger>
    );
  }

  return (
    <span data-testid="ballot-tally" className={className}>
      {content}
      <span className="sr-only">
        <Trans
          ns="invite"
          i18nKey="ballotAvailableCount"
          defaults="{count} available"
          values={{ count: value }}
        />
      </span>
    </span>
  );
}

/**
 * The one popover every count opens, rendered once for the ballot, so a long
 * poll doesn't mount one per row. `children` draws the open option's
 * breakdown from the ballot's live state.
 */
export function BallotBreakdownPopover({
  handle,
  children,
}: {
  handle: BallotBreakdownHandle;
  children: (optionId: string) => React.ReactNode;
}) {
  // Whether a click holds the breakdown open. Base UI lets a click close one
  // that hover opened once 500ms have passed, so a click after reading it
  // would shut it; here the click pins it instead, and leaving no longer closes it.
  const pinnedRef = React.useRef(false);
  return (
    <Popover
      handle={handle}
      onOpenChange={(open, details) => {
        if (open) {
          pinnedRef.current = details.reason !== "trigger-hover";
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
      {({ payload }) =>
        payload ? (
          // React events cross the portal: keep clicks in here from reaching
          // the row, which would change the vote.
          <PopoverContent
            align="end"
            className="w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
            onClick={(event) => event.stopPropagation()}
          >
            {children(payload)}
          </PopoverContent>
        ) : null
      }
    </Popover>
  );
}
