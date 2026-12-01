"use client";

import { VoteBreakdown } from "@/features/poll/components/vote-breakdown";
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
  timeZone,
  tallies,
  votes,
}: {
  option: Ballot["options"][number];
  timeZone: string | null;
  tallies: BallotTallies;
  votes: (BallotVote | null)[];
}) {
  return (
    <BallotBreakdown
      option={option}
      timeZone={timeZone}
      entries={optionBreakdown({ tallies, votes })}
    />
  );
}

/** Who answered what on one option, as the body of the count's popover. */
export function BallotBreakdown({
  option,
  timeZone,
  entries,
}: {
  option: Ballot["options"][number];
  timeZone: string | null;
  /** Ordered as they should be listed. */
  entries: BallotBreakdownEntry[];
}) {
  return (
    <VoteBreakdown
      option={{
        startTime: new Date(option.startTime),
        duration: option.duration,
      }}
      floating={timeZone === null}
      entries={entries.flatMap((entry) =>
        // Names are only withheld where the breakdown isn't offered.
        entry.name === null
          ? []
          : [
              {
                id: entry.responseId,
                name: entry.name,
                vote: entry.vote ?? undefined,
              },
            ],
      )}
    />
  );
}
