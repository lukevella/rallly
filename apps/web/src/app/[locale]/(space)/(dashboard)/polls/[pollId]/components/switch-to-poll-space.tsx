"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { useMutation } from "@tanstack/react-query";
import React from "react";
import { setActiveSpaceAction } from "@/features/space/actions";

/**
 * Makes the poll's space the active one, then the page renders again in it.
 * Runs on mount rather than during the server render so a prefetch of the
 * poll never switches the user's space behind their back.
 */
export function SwitchToPollSpace({
  spaceId,
  children,
}: {
  spaceId: string;
  /** Shown while the switch is in flight: the tab's skeleton. */
  children: React.ReactNode;
}) {
  const { mutate } = useMutation(
    mutationOptions(setActiveSpaceAction, { throwOnError: true }),
  );
  React.useEffect(() => {
    mutate({ spaceId });
  }, [mutate, spaceId]);
  return children;
}
