"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { useMutation } from "@tanstack/react-query";
import React from "react";
import { adoptOrphanedPollsAction } from "@/features/poll/actions";
import { setActiveSpaceAction } from "@/features/space/actions";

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
  const switchSpace = useMutation(
    mutationOptions(setActiveSpaceAction, { throwOnError: true }),
  );
  const adoptPolls = useMutation(
    mutationOptions(adoptOrphanedPollsAction, { throwOnError: true }),
  );
  const { mutate: switchTo } = switchSpace;
  const { mutate: adopt } = adoptPolls;
  React.useEffect(() => {
    if (spaceId) {
      switchTo({ spaceId });
    } else {
      adopt();
    }
  }, [spaceId, switchTo, adopt]);
  return children;
}
