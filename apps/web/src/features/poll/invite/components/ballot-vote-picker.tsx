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
import * as React from "react";
import VoteIcon from "@/features/poll/components/vote-icon";
import { BallotVoteMark } from "@/features/poll/invite/components/ballot-vote-mark";
import type { BallotVote } from "@/features/poll/invite/types";
import { useTranslation } from "@/i18n/client";

type PickerPayload = { optionId: string; vote: BallotVote | undefined };

export type BallotVotePickerHandle = DropdownMenuHandle<PickerPayload>;

/** One handle per ballot: every row's mark opens the same menu. */
export const createBallotVotePickerHandle = () =>
  createDropdownMenuHandle<PickerPayload>();

/**
 * A row's mark, which opens the ballot's menu to pick an answer outright
 * instead of cycling to it. A pointer shortcut like the row itself: the row's
 * radios are the keyboard and screen reader path, so it stays out of both.
 */
export function BallotVotePickerTrigger({
  handle,
  optionId,
  vote,
}: {
  handle: BallotVotePickerHandle;
  optionId: string;
  vote: BallotVote | undefined;
}) {
  return (
    <DropdownMenuTrigger
      handle={handle}
      payload={{ optionId, vote }}
      openOnHover
      delay={150}
      aria-hidden="true"
      tabIndex={-1}
      render={<button type="button" />}
      data-testid="ballot-vote-picker"
      className="-m-2 flex shrink-0 cursor-pointer rounded-control p-2 transition-colors hover:bg-foreground/5 data-popup-open:bg-foreground/5"
    >
      <BallotVoteMark vote={vote} />
    </DropdownMenuTrigger>
  );
}

/** The one menu every row's mark opens, rendered once for the ballot. */
export function BallotVotePickerMenu({
  handle,
  allowTentativeVotes,
  onPick,
}: {
  handle: BallotVotePickerHandle;
  allowTentativeVotes: boolean;
  onPick: (optionId: string, vote: BallotVote) => void;
}) {
  const { t } = useTranslation();
  // Base UI lets a click close a menu that hover opened, so a click on the
  // mark after it opened would shut it; the click pins it open instead.
  const pinnedRef = React.useRef(false);
  const choices: { type: BallotVote; label: string }[] = [
    { type: "yes", label: t("yes", { defaultValue: "Yes" }) },
    ...(allowTentativeVotes
      ? [
          {
            type: "ifNeedBe" as const,
            label: t("ifNeedBe", { defaultValue: "If need be" }),
          },
        ]
      : []),
    { type: "no", label: t("no", { defaultValue: "No" }) },
  ];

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
            align="start"
            className="min-w-44"
            onClick={(event) => event.stopPropagation()}
          >
            <DropdownMenuRadioGroup
              value={payload.vote ?? null}
              onValueChange={(value: BallotVote) =>
                onPick(payload.optionId, value)
              }
            >
              {choices.map(({ type, label }) => (
                <DropdownMenuRadioItem key={type} value={type}>
                  <VoteIcon type={type} />
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        ) : null
      }
    </DropdownMenu>
  );
}
