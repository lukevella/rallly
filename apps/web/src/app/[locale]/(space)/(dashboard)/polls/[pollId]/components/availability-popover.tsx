"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import {
  CalendarCheckIcon,
  CalendarXIcon,
  ChevronDownIcon,
  UsersIcon,
} from "lucide-react";
import React from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { usePoll } from "@/features/poll/client";
import type { VoteType } from "@/features/poll/constants";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans } from "@/i18n/client";
import { OptionDateHeader } from "./option-date";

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
  view: "list" | "table" | "best_date";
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
  const participantsById = React.useMemo(
    () =>
      new Map(participants.map((participant) => [participant.id, participant])),
    [participants],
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
        className="w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
      >
        <div className="flex shrink-0 flex-col gap-3 border-popover-border border-b p-3">
          <OptionDateHeader option={option} floating={floating} />
          {onFinalize ? (
            <Button
              size="sm"
              className="w-full"
              onClick={() => {
                // Closed first, so the finalize dialog isn't stacked on it.
                setOpen(false);
                onFinalize();
              }}
            >
              <CalendarCheckIcon data-icon="inline-start" aria-hidden="true" />
              <Trans
                i18nKey="pollResultsPickThisDate"
                defaults="Pick this date"
              />
            </Button>
          ) : null}
        </div>
        {/* Scrolls on its own, so a long list keeps the header in view. */}
        <div className="max-h-72 overflow-y-auto overscroll-contain px-3 py-2.5">
          <VoteBreakdown
            optionId={option.id}
            votes={option.votes}
            participants={participants}
            participantsById={participantsById}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Who can make one option (left) and who can't (right), side by side when
 * there is room.
 * If need be counts as available; people who haven't answered close the
 * second list. Each answer shows as a badge on the avatar.
 */
function VoteBreakdown({
  optionId,
  votes,
  participants,
  participantsById,
}: {
  optionId: string;
  votes: { yes: string[]; ifNeedBe: string[]; no: string[] };
  participants: Participant[];
  participantsById: Map<string, Participant>;
}) {
  if (participants.length === 0) {
    return (
      <EmptyState className="py-4">
        <EmptyStateIcon>
          <UsersIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans i18nKey="pollResultsNoVotes" defaults="No responses yet" />
        </EmptyStateTitle>
      </EmptyState>
    );
  }

  const noAnswer = participants
    .filter((p) => !p.votes.some((vote) => vote.optionId === optionId))
    .map((p) => p.id);
  const available = [
    ...votes.yes.map((id) => ({ id, type: "yes" as VoteType | undefined })),
    ...votes.ifNeedBe.map((id) => ({
      id,
      type: "ifNeedBe" as VoteType | undefined,
    })),
  ];
  const unavailable = [
    ...votes.no.map((id) => ({ id, type: "no" as VoteType | undefined })),
    ...noAnswer.map((id) => ({ id, type: undefined })),
  ];

  if (available.length === 0) {
    return (
      <EmptyState className="py-4">
        <EmptyStateIcon>
          <CalendarXIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans
            i18nKey="pollResultsNoOneAvailable"
            defaults="No one can make it"
          />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="pollResultsNoOneAvailableDescription"
            defaults="{count, plural, one {# participant said no or didn't answer for this date.} other {# participants said no or didn't answer for this date.}}"
            values={{ count: unavailable.length }}
          />
        </EmptyStateDescription>
      </EmptyState>
    );
  }

  // One list: who can make it first, then who can't or didn't answer.
  return (
    <BreakdownList
      entries={[...available, ...unavailable]}
      participantsById={participantsById}
    />
  );
}

function BreakdownList({
  entries,
  participantsById,
}: {
  entries: { id: string; type?: VoteType }[];
  participantsById: Map<string, Participant>;
}) {
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {entries.map(({ id, type }) => {
        const participant = participantsById.get(id);
        return participant ? (
          <li key={id} className="flex min-w-0 items-center gap-2.5">
            {/* The answer as a coloured dot on the avatar, named for screen readers. */}
            <span className="relative shrink-0">
              <OptimizedAvatarImage
                size="sm"
                name={participant.name}
                src={participant.image ?? undefined}
              />
              <VoteDot type={type} />
            </span>
            <span className="truncate text-foreground">{participant.name}</span>
          </li>
        ) : null;
      })}
    </ul>
  );
}

const voteDotColor: Record<VoteType, string> = {
  yes: "bg-green-500",
  ifNeedBe: "bg-amber-400",
  no: "bg-gray-400",
};

/** A vote as a dot on an avatar's corner; hollow when there is no answer. */
function VoteDot({ type }: { type?: VoteType }) {
  return (
    <span
      className={cn(
        "absolute right-0 bottom-0 size-2 rounded-full ring-2 ring-popover",
        type
          ? voteDotColor[type]
          : "bg-popover shadow-[inset_0_0_0_1.5px_var(--color-gray-400)]",
      )}
    >
      <span className="sr-only">
        {type === "yes" ? (
          <Trans i18nKey="yes" defaults="Yes" />
        ) : type === "ifNeedBe" ? (
          <Trans i18nKey="ifNeedBe" defaults="If need be" />
        ) : type === "no" ? (
          <Trans i18nKey="no" defaults="No" />
        ) : (
          <Trans i18nKey="pending" defaults="Pending" />
        )}
      </span>
    </span>
  );
}
