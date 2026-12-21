"use client";

import type { DropdownMenuHandle } from "@rallly/ui/dropdown-menu";
import {
  createDropdownMenuHandle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { VoteIcon } from "@rallly/ui/vote-icon";
import * as React from "react";
import { BallotVoteMark } from "@/features/poll/invite/components/ballot-vote-mark";
import type { BallotVote } from "@/features/poll/invite/types";
import { useTranslation } from "@/i18n/client";

type PickerPayload = {
  optionId: string;
  vote: BallotVote | undefined;
  allowTentativeVotes: boolean;
};

export type BallotVotePickerHandle = DropdownMenuHandle<PickerPayload>;

/** One handle per ballot: every row's mark opens the same menu. */
export const createBallotVotePickerHandle = () =>
  createDropdownMenuHandle<PickerPayload>();

/**
 * Whether a press is a finger's. Screen readers send presses with no size;
 * they get the menu, which says what the answers are.
 */
export function isTap(event: React.PointerEvent) {
  return event.pointerType === "touch" && (event.width > 0 || event.height > 0);
}

/** The answers in menu order; each one's number key is its place. */
function answerChoices(allowTentativeVotes: boolean): BallotVote[] {
  return allowTentativeVotes ? ["yes", "ifNeedBe", "no"] : ["yes", "no"];
}

/** The answer a number key stands for, if it stands for one. */
function choiceForKey(key: string, allowTentativeVotes: boolean) {
  const choices = answerChoices(allowTentativeVotes);
  return /^[1-9]$/.test(key) ? choices[Number(key) - 1] : undefined;
}

function useAnswerLabels(): Record<BallotVote, string> {
  const { t } = useTranslation("invite");
  return {
    yes: t("yes", { defaultValue: "Yes" }),
    ifNeedBe: t("ifNeedBe", { defaultValue: "If need be" }),
    no: t("no", { defaultValue: "No" }),
  };
}

/**
 * A row's mark and its answer: a menu button that opens the ballot's menu to
 * pick an answer, opened by a click, a hover, Enter or Space. A tap cycles the
 * answer instead, as it does on the rest of the row. The up and down
 * arrows are left to the ballot, which moves between rows with them. A number
 * key picks an answer without opening it.
 */
export function BallotVotePickerTrigger({
  handle,
  optionId,
  vote,
  allowTentativeVotes,
  tabStop,
  tappedRef,
  onTap,
  onPick,
}: {
  handle: BallotVotePickerHandle;
  optionId: string;
  vote: BallotVote | undefined;
  allowTentativeVotes: boolean;
  /** Whether Tab lands here: the ballot's rows share one stop. */
  tabStop: boolean;
  /** Whether the press being handled is a finger's. */
  tappedRef: React.RefObject<boolean>;
  onTap: () => void;
  onPick: (vote: BallotVote) => void;
}) {
  const { t } = useTranslation("invite");
  const answerLabels = useAnswerLabels();
  return (
    <DropdownMenuTrigger
      handle={handle}
      payload={{ optionId, vote, allowTentativeVotes }}
      openOnHover
      delay={150}
      render={<button type="button" />}
      aria-label={
        vote
          ? t("ballotVotePickerAnswer", {
              defaultValue: "Your answer: {answer}",
              answer: answerLabels[vote],
            })
          : t("ballotVotePickerNoAnswer", {
              defaultValue: "Not answered",
            })
      }
      tabIndex={tabStop ? 0 : -1}
      // Kept from the menu, which would otherwise remember a touch it never
      // sees click and ignore the next click that comes with no press.
      onPointerDown={(event) => {
        if (isTap(event)) event.preventBaseUIHandler();
      }}
      // The menu opens on mouse down, which a tap also fires.
      onMouseDown={(event) => {
        if (tappedRef.current) event.preventBaseUIHandler();
      }}
      onClick={(event) => {
        if (!tappedRef.current) return;
        event.preventBaseUIHandler();
        onTap();
      }}
      onKeyDown={(event) => {
        // Up and down never open the menu, modified or not; the ballot moves
        // between rows with the unmodified ones.
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventBaseUIHandler();
          return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const choice = choiceForKey(event.key, allowTentativeVotes);
        if (!choice) return;
        event.preventDefault();
        onPick(choice);
      }}
      data-testid="ballot-vote-picker"
      className="-m-2 flex shrink-0 cursor-pointer scroll-mt-16 scroll-mb-24 rounded-control p-2 outline-ring transition-colors hover:bg-foreground/5 focus-visible:outline-2 data-popup-open:bg-foreground/5"
    >
      <BallotVoteMark vote={vote} />
    </DropdownMenuTrigger>
  );
}

/** The one menu every row's mark opens, rendered once for the ballot. */
export function BallotVotePickerMenu({
  handle,
  onPick,
}: {
  handle: BallotVotePickerHandle;
  onPick: (optionId: string, vote: BallotVote, via: "menu" | "key") => void;
}) {
  const answerLabels = useAnswerLabels();
  // Base UI lets a click close a menu that hover opened, so a click on the
  // mark after it opened would shut it; the click pins it open instead.
  const pinnedRef = React.useRef(false);

  return (
    <DropdownMenu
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
          // the row, which would cycle the answer again.
          <DropdownMenuContent
            // The answer labels, readable in session replays
            data-replay-unmask=""
            align="start"
            className="min-w-48"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              const choice = choiceForKey(
                event.key,
                payload.allowTentativeVotes,
              );
              if (!choice) return;
              event.preventDefault();
              onPick(payload.optionId, choice, "key");
              handle.close();
            }}
          >
            <DropdownMenuRadioGroup
              value={payload.vote ?? null}
              onValueChange={(value: BallotVote) =>
                onPick(payload.optionId, value, "menu")
              }
            >
              {answerChoices(payload.allowTentativeVotes).map((type, index) => (
                <DropdownMenuRadioItem
                  key={type}
                  value={type}
                  aria-keyshortcuts={String(index + 1)}
                  shortcut={index + 1}
                >
                  {/* Decorative: the label names the item. */}
                  <VoteIcon type={type} />
                  {answerLabels[type]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        ) : null
      }
    </DropdownMenu>
  );
}
