"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { PencilIcon } from "lucide-react";
import { PollTimesScope } from "@/features/poll/client";
import { VoteBreakdown } from "@/features/poll/components/vote-breakdown";
import { Trans, useTranslation } from "@/i18n/client";
import type {
  Ballot,
  BallotBreakdownEntry,
  BallotTallies,
  BallotVote,
} from "../types";
import { optionBreakdown } from "../utils";

/**
 * The breakdown worked out from the tallies. Rendered inside the popover, so
 * the list is only built while it is open.
 */
export function BallotOptionBreakdown({
  option,
  floating,
  tallies,
  votes,
  activeResponseId,
  liveVote,
}: {
  option: Ballot["options"][number];
  /** Stored wall times, shown unconverted. */
  floating: boolean;
  tallies: BallotTallies;
  votes: (BallotVote | null)[];
  activeResponseId: string | null;
  liveVote: BallotVote | undefined;
}) {
  const { t } = useTranslation("invite");
  return (
    <BallotBreakdown
      option={option}
      floating={floating}
      entries={optionBreakdown({
        tallies,
        votes,
        activeResponseId,
        liveVote,
        viewerName: t("you", { defaultValue: "You" }),
      })}
    />
  );
}

/** Who answered what on one option, as the body of the count's popover. */
export function BallotBreakdown({
  option,
  floating,
  entries,
}: {
  option: Ballot["options"][number];
  floating: boolean;
  /** Ordered as they should be listed. */
  entries: BallotBreakdownEntry[];
}) {
  return (
    // The option heading is a poll time.
    <PollTimesScope>
      <VoteBreakdown
        option={{
          startTime: new Date(option.startTime),
          duration: option.duration,
        }}
        floating={floating}
        entries={entries.flatMap((entry) =>
          // Names are only withheld where the breakdown isn't offered.
          entry.name === null
            ? []
            : [
                {
                  id: entry.responseId,
                  name: entry.name,
                  vote: entry.vote ?? undefined,
                  badge: entry.viewer?.unsaved ? <UnsavedBadge /> : undefined,
                },
              ],
        )}
      />
    </PollTimesScope>
  );
}

/** An unsaved answer, drawn like the Pro badge. */
function UnsavedBadge() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span />}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
      >
        <PencilIcon aria-hidden="true" className="size-3" />
        <span className="sr-only">
          <Trans
            ns="invite"
            i18nKey="voteStatusUnsaved"
            defaults="Unsaved changes"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        <Trans
          ns="invite"
          i18nKey="voteStatusUnsaved"
          defaults="Unsaved changes"
        />
      </TooltipContent>
    </Tooltip>
  );
}
