"use client";

import { Card } from "@rallly/ui/card";
import { createBreakpoint } from "react-use";
import { PollTimesScope } from "@/features/poll/client";
import DesktopPoll from "@/features/poll/components/desktop-poll";
import MobilePoll from "@/features/poll/components/mobile-poll";
import { PollOutcome } from "@/features/poll/components/poll-outcome";

const useBreakpoint = createBreakpoint({ list: 320, table: 640 });

export function ResponsiveResults() {
  const breakpoint = useBreakpoint();
  const PollComponent = breakpoint === "table" ? DesktopPoll : MobilePoll;

  // The options, their times and the scheduled date are all poll times.
  return (
    <PollTimesScope>
      <PollOutcome frame={Card}>
        <PollComponent />
      </PollOutcome>
    </PollTimesScope>
  );
}
