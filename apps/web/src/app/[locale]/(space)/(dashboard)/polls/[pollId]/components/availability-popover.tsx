"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import { CalendarCheckIcon, ChevronDownIcon } from "lucide-react";
import React from "react";
import { usePoll } from "@/features/poll/client";
import type { VoteBreakdownEntry } from "@/features/poll/components/vote-breakdown";
import { VoteBreakdown } from "@/features/poll/components/vote-breakdown";
import type { VoteType } from "@/features/poll/constants";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans } from "@/i18n/client";

type Option = { id: string; startTime: Date; duration: number };
type Participant = {
  id: string;
  name: string;
  image: string | null;
  votes: { optionId: string; type: VoteType }[];
};

/**
 * People who can make an option (yes and if need be together), as a button
 * that opens who answered what.
 */
export function AvailabilityPopover({
  option,
  participants,
  floating,
  highlight,
  view,
  onFinalize,
}: {
  option: Option & {
    votes: { yes: string[]; ifNeedBe: string[]; no: string[] };
  };
  participants: Participant[];
  floating: boolean;
  highlight: boolean;
  /** Where it sits, for analytics. */
  view: "list" | "table" | "overview_top_dates";
  /** Omitted once a date can no longer be picked. */
  onFinalize?: () => void;
}) {
  const poll = usePoll();
  const [open, setOpenState] = React.useState(false);
  const setOpen = (next: boolean) => {
    if (next) {
      posthog?.capture("poll_page:breakdown_open", {
        view,
        ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
      });
    }
    setOpenState(next);
  };
  const count = option.votes.yes.length + option.votes.ifNeedBe.length;
  const entries = React.useMemo(
    () =>
      breakdownEntries({
        optionId: option.id,
        votes: option.votes,
        participants,
      }),
    [option.id, option.votes, participants],
  );
  const countLabel = (
    <>
      <span aria-hidden="true">
        {count}
        <span className="text-muted-foreground text-xs">
          /{participants.length}
        </span>
      </span>
      <span className="sr-only">
        <Trans
          i18nKey="pollResultsAvailableCount"
          defaults="{count} of {total} available"
          values={{ count, total: participants.length }}
        />
      </span>
    </>
  );
  const triggerClassName = cn(
    "gap-2 px-2 tabular-nums",
    highlight ? "text-foreground" : "text-muted-foreground",
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" className={triggerClassName} />
        }
      >
        {countLabel}
        <ChevronDownIcon aria-hidden="true" className="size-3.5 opacity-60" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto overscroll-contain p-0"
      >
        <VoteBreakdown
          option={option}
          floating={floating}
          entries={entries}
          footer={
            onFinalize ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  // Closed first, so the finalize dialog isn't stacked on it.
                  setOpen(false);
                  onFinalize();
                }}
              >
                <CalendarCheckIcon
                  data-icon="inline-start"
                  aria-hidden="true"
                />
                <Trans
                  i18nKey="pollResultsPickThisDate"
                  defaults="Pick this date"
                />
              </Button>
            ) : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}

/** Who can make it first, then who can't, then who hasn't answered. */
function breakdownEntries({
  optionId,
  votes,
  participants,
}: {
  optionId: string;
  votes: { yes: string[]; ifNeedBe: string[]; no: string[] };
  participants: Participant[];
}): VoteBreakdownEntry[] {
  const byId = new Map(participants.map((p) => [p.id, p]));
  const entry = (id: string, vote?: VoteType) => {
    const participant = byId.get(id);
    return participant
      ? [{ id, name: participant.name, image: participant.image, vote }]
      : [];
  };
  return [
    ...votes.yes.flatMap((id) => entry(id, "yes")),
    ...votes.ifNeedBe.flatMap((id) => entry(id, "ifNeedBe")),
    ...votes.no.flatMap((id) => entry(id, "no")),
    ...participants
      .filter((p) => !p.votes.some((vote) => vote.optionId === optionId))
      .flatMap((p) => entry(p.id)),
  ];
}
