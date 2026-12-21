"use client";

import { cn } from "@rallly/ui";
import * as React from "react";
import type { BallotBreakdownHandle } from "@/features/poll/invite/components/ballot-count";
import { BallotCount } from "@/features/poll/invite/components/ballot-count";
import { BallotTimeText } from "@/features/poll/invite/components/ballot-time-text";
import type { BallotVotePickerHandle } from "@/features/poll/invite/components/ballot-vote-picker";
import { BallotVotePickerTrigger } from "@/features/poll/invite/components/ballot-vote-picker";
import type {
  Ballot,
  BallotTallies,
  BallotVote,
} from "@/features/poll/invite/types";
import { availableCount, nextVote } from "@/features/poll/invite/utils";
import { Trans, useTranslation } from "@/i18n/client";

/** The hover for the rows a mouse can cycle. */
const rowHoverClassName: Record<BallotVote | "none", string> = {
  none: "[@media(pointer:fine)]:hover:border-gray-400 dark:[@media(pointer:fine)]:hover:border-gray-500",
  no: "[@media(pointer:fine)]:hover:border-gray-400 dark:[@media(pointer:fine)]:hover:border-gray-500",
  yes: "[@media(pointer:fine)]:hover:border-green-600 dark:[@media(pointer:fine)]:hover:border-green-400",
  ifNeedBe:
    "[@media(pointer:fine)]:hover:border-amber-600 dark:[@media(pointer:fine)]:hover:border-amber-400",
};

const noVotes: (BallotVote | null)[] = [];

const kbdClassName =
  "inline-flex min-w-5 items-center justify-center rounded border bg-muted px-1 font-sans text-[0.6875rem] leading-4";

/**
 * How an answer was given: a click on the row, a tap on the mark, a pick from
 * the menu, or a number key. The picker is told when it can't be taken.
 */
export type BallotVoteSource = "row" | "mark" | "menu" | "key";

/**
 * One option to answer: a fieldset named by its full date and time, the
 * picker that answers it, and the count. Memoized, so an answer re-renders only its own row.
 */
export const BallotVoteRow = React.memo(function BallotVoteRow({
  option,
  vote,
  allowTentativeVotes,
  legend,
  label,
  weekday,
  end,
  timesChangedAt,
  total,
  tallies,
  activeResponseId,
  breakdownHandle,
  pickerHandle,
  tabStop,
  showTapHint,
  onFocusRow,
  onVote,
}: {
  option: Ballot["options"][number];
  vote: BallotVote | undefined;
  allowTentativeVotes: boolean;
  /** The full date and time, for assistive technology. */
  legend: string;
  /** The time on screen, or a date poll's day. */
  label: string;
  /** A date poll's weekday, shown beside the day. */
  weekday?: string;
  /** The end of a timed option, shown quieter after its start. */
  end?: string;
  /** When the viewer last changed the time zone or format. */
  timesChangedAt: React.RefObject<number>;
  total: number;
  tallies: BallotTallies | null;
  activeResponseId: string | null;
  /**
   * Makes the count open the ballot's popover of who answered what; absent
   * when names are withheld.
   */
  breakdownHandle?: BallotBreakdownHandle;
  /** Opens the ballot's one menu for picking an answer outright. */
  pickerHandle: BallotVotePickerHandle;
  /** Whether Tab lands on this row: the rows share one stop. */
  tabStop: boolean;
  /** Says that another tap moves a yes on to if need be. */
  showTapHint: boolean;
  /** Makes this row the one Tab lands on. */
  onFocusRow: (optionId: string) => void;
  onVote: (
    optionId: string,
    vote: BallotVote,
    from: BallotVoteSource,
    tapped?: boolean,
  ) => void;
}) {
  const { t } = useTranslation("invite");
  const optionId = option.id;
  const votes = tallies?.votes[optionId] ?? noVotes;
  const liveCount = tallies
    ? availableCount({ tallies, votes, activeResponseId, liveVote: vote })
    : null;
  const countId = `count-${optionId}`;
  const tapHint = showTapHint && vote === "yes";
  const tappedRef = React.useRef(false);
  const cycle = (from: "row" | "mark", tapped: boolean) =>
    onVote(optionId, nextVote(vote, allowTentativeVotes), from, tapped);

  return (
    <fieldset
      data-testid="ballot-vote-row"
      data-vote={vote ?? "none"}
      aria-describedby={liveCount !== null ? countId : undefined}
      // Screen readers send presses with no size; they get the menu, which
      // says what the answers are.
      onPointerDown={(event) => {
        tappedRef.current =
          event.pointerType === "touch" &&
          (event.width > 0 || event.height > 0);
      }}
      // A touch that scrolls never clicks.
      onPointerCancel={() => {
        tappedRef.current = false;
      }}
      onClick={(event) => {
        // The mark has read it by now. A click that follows no press, as a
        // screen reader's can, is not a tap.
        const tapped = tappedRef.current;
        tappedRef.current = false;
        // A click or a tap, never for the picker or the count:
        // they do their own thing.
        if ((event.target as Element).closest("button")) return;
        cycle("row", tapped);
      }}
      // Recorded even on the current stop, which may only be the fallback.
      onFocus={() => onFocusRow(optionId)}
      // The rows share one Tab stop: up and down move between them, keeping
      // to the mark or the count, and left and right move between the two.
      onKeyDown={(event) => {
        // The click a key fires on the mark is not a tap.
        tappedRef.current = false;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
          return;
        }
        const target = event.target as Element;
        const from =
          target.closest("[data-testid]")?.getAttribute("data-testid") ??
          "ballot-vote-picker";
        let next: Element | null | undefined;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          const to =
            event.key === "ArrowRight" && from === "ballot-vote-picker"
              ? "ballot-tally"
              : event.key === "ArrowLeft" && from === "ballot-tally"
                ? "ballot-vote-picker"
                : null;
          next = to
            ? event.currentTarget.querySelector(`button[data-testid=${to}]`)
            : null;
        } else if (
          event.key === "ArrowUp" ||
          event.key === "ArrowDown" ||
          event.key === "Home" ||
          event.key === "End"
        ) {
          const list =
            event.currentTarget.closest<HTMLElement>("[data-ballot-rows]");
          // Once the arrows have been found, the hint has done its job.
          if (list) list.dataset.arrowsUsed = "";
          const rows = Array.from(
            list?.querySelectorAll("fieldset[data-testid=ballot-vote-row]") ??
              [],
          );
          const index = rows.indexOf(event.currentTarget);
          const row =
            event.key === "Home"
              ? rows[0]
              : event.key === "End"
                ? rows.at(-1)
                : rows[index + (event.key === "ArrowUp" ? -1 : 1)];
          next =
            row?.querySelector(`button[data-testid=${from}]`) ??
            row?.querySelector("button[data-testid=ballot-vote-picker]");
        }
        if (!(next instanceof HTMLElement)) return;
        event.preventDefault();
        next.focus();
      }}
      className={cn(
        "group relative isolate flex min-h-12.5 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 overflow-hidden rounded-control-lg border bg-card py-1.5 pr-3.5 pl-3 lg:[@media(pointer:fine)]:min-h-10 lg:[@media(pointer:fine)]:py-0",
        "cursor-pointer touch-manipulation select-none [-webkit-tap-highlight-color:transparent]",
        rowHoverClassName[vote ?? "none"],
        vote === "yes" && "border-green-400 dark:border-green-500/60",
        vote === "ifNeedBe" && "border-amber-400 dark:border-amber-500/60",
      )}
    >
      {/* The full date for readers; the day heading above carries it on screen. */}
      <legend className="sr-only">{legend}</legend>
      {liveCount !== null && total > 0 ? (
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-0 left-0 -z-10 w-full origin-left transition-[transform,background-color] duration-200 motion-reduce:transition-none",
            vote === "yes"
              ? "bg-green-100 dark:bg-green-500/25"
              : vote === "ifNeedBe"
                ? "bg-amber-100 dark:bg-amber-500/25"
                : "bg-gray-200 dark:bg-white/10",
          )}
          // Scaled, not sized, so a changing count animates without layout.
          style={{
            transform: `scaleX(${Math.round((liveCount / total) * 100) / 100})`,
          }}
        />
      ) : null}
      {/* The row shows one mark, as the answer it cycles; the mark opens a
    menu to pick one outright, or cycles too when tapped, and is what the keyboard reaches. */}
      <BallotVotePickerTrigger
        handle={pickerHandle}
        optionId={optionId}
        vote={vote}
        allowTentativeVotes={allowTentativeVotes}
        tabStop={tabStop}
        tappedRef={tappedRef}
        onTap={() => cycle("mark", true)}
        onPick={(choice) => onVote(optionId, choice, "key")}
      />
      <span
        aria-hidden="true"
        data-testid="option-time"
        className="flex min-h-9 min-w-0 flex-1 flex-col items-start justify-center text-sm tabular-nums lg:[@media(pointer:fine)]:min-h-9.5"
      >
        {/* With the hint under it, the time gives up line height so the row
        stays as tall as it was and nothing below it moves. */}
        <span className={cn("max-w-full", tapHint && "leading-5")}>
          <BallotTimeText
            value={
              weekday !== undefined
                ? { day: label, weekday }
                : end !== undefined
                  ? { start: label, end }
                  : label
            }
            changedAt={timesChangedAt}
          />
        </span>
        {tapHint ? (
          <span
            data-testid="ballot-tap-hint"
            className="max-w-full truncate text-muted-foreground text-xs leading-4"
          >
            <Trans
              ns="invite"
              i18nKey="ballotTapAgainHint"
              defaults="Tap again for if need be"
            />
          </span>
        ) : null}
      </span>
      {/* For keyboard users, who would otherwise expect Tab to reach the next
      option; screen readers are told in the ballot's instructions. */}
      <span
        aria-hidden="true"
        data-testid="ballot-arrow-hint"
        className="[[data-arrows-used]_&]:hidden! hidden items-center gap-1 text-muted-foreground text-xs group-has-[[data-testid=ballot-vote-picker]:focus-visible]:flex"
      >
        <Trans
          ns="invite"
          i18nKey="ballotArrowKeysHint"
          defaults="<kbd>↑</kbd><kbd>↓</kbd> to move"
          components={{ kbd: <kbd className={kbdClassName} /> }}
        />
      </span>
      {liveCount !== null && tallies ? (
        <span
          aria-hidden={breakdownHandle === undefined ? true : undefined}
          className="[&_[data-testid=ballot-tally]]:text-foreground"
        >
          <BallotCount
            value={liveCount}
            breakdown={
              breakdownHandle === undefined
                ? undefined
                : { handle: breakdownHandle, optionId, outOfTabOrder: true }
            }
          />
        </span>
      ) : null}
      {liveCount !== null ? (
        <p id={countId} className="sr-only">
          {t("screenReaderOptionCount", {
            defaultValue:
              "{count, plural, =0 {No one has said they can make this yet} one {# person can make this} other {# people can make this}}",
            count: liveCount,
          })}
        </p>
      ) : null}
    </fieldset>
  );
});
