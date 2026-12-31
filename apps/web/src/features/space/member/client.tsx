"use client";

import { useIsFree } from "@/features/billing/client";
import type { Assignee } from "@/features/space/member/types";

/** The members who can take over something from its current owner, if any. */
export function useAssignees({
  members,
  currentUserId,
}: {
  members: Assignee[];
  currentUserId: string | null;
}) {
  const isFree = useIsFree();
  return members.filter(
    (member) =>
      member.userId !== currentUserId &&
      // Only the owner's membership is effective in a free space
      (!isFree || member.isOwner),
  );
}
