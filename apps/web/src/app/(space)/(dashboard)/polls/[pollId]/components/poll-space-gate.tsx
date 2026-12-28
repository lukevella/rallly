"use client";

import React from "react";
import { adoptOrphanedPollsAction } from "@/features/poll/actions";
import { setActiveSpaceAction } from "@/features/space/actions";
import { useSafeAction } from "@/lib/safe-action/client";

/**
 * Brings a poll the user manages into the active space, then the page
 * renders again with it there: a poll in another of their spaces switches
 * to that space, and their poll in no space moves into the active one.
 * Runs on mount rather than during the server render so a prefetch of the
 * poll never changes anything behind the user's back.
 */
export function PollSpaceGate({
  spaceId,
  children,
}: {
  /** The poll's space, or null when it belongs to none. */
  spaceId: string | null;
  /** Shown while the change is in flight: the tab's skeleton. */
  children: React.ReactNode;
}) {
  const switchSpace = useSafeAction(setActiveSpaceAction, {
    invalidates: ["eventTypes"],
  });
  const adoptPolls = useSafeAction(adoptOrphanedPollsAction, {
    invalidates: ["search", "polls.invites.suggestions"],
  });
  const { execute: switchTo } = switchSpace;
  const { execute: adopt } = adoptPolls;
  React.useEffect(() => {
    if (spaceId) {
      switchTo({ spaceId });
    } else {
      adopt();
    }
  }, [spaceId, switchTo, adopt]);
  // A failed change leaves the skeleton up forever: hand it to the error
  // boundary instead.
  if (switchSpace.hasErrored || adoptPolls.hasErrored) {
    throw new Error("Failed to move the poll into the active space");
  }
  return children;
}
