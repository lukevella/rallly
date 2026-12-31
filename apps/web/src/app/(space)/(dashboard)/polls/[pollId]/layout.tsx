import type React from "react";
import { Suspense } from "react";
import {
  loadOptionalManagedPoll,
  loadOptionalPollNoAccess,
} from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { loadSpaceMembers } from "@/features/space/member/loaders";
import { PollNoAccess } from "./components/poll-no-access";
import { PollPageShell } from "./components/poll-page-shell";
import { PollPageShellSkeleton } from "./components/poll-page-skeleton";
import { UnassignedPollAlert } from "./components/unassigned-poll-alert";

/**
 * The poll's header (title and tabs) stays in place while switching tabs;
 * only the tab's own content falls back to its skeleton.
 */
export default function Layout({
  params,
  children,
}: {
  params: Promise<{ pollId: string }>;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PollPageShellSkeleton />}>
      <PollLayout params={params}>{children}</PollLayout>
    </Suspense>
  );
}

async function PollLayout({
  params,
  children,
}: {
  params: Promise<{ pollId: string }>;
  children: React.ReactNode;
}) {
  const { pollId } = await params;
  const data = await loadOptionalManagedPoll(pollId);

  if (!data) {
    // A poll that exists but isn't theirs gets a way out instead of the
    // 404, for every tab under it.
    const noAccess = await loadOptionalPollNoAccess(pollId);
    if (noAccess) {
      return <PollNoAccess pollId={pollId} email={noAccess.email} />;
    }
    // No poll: the page's notFound() renders the poll 404 without a header.
    return children;
  }

  const { poll } = data;
  const members = poll.spaceId ? await loadAssignees(poll.spaceId) : null;

  return (
    <PollPageShell data={data} members={members ?? []}>
      {poll.spaceId && !poll.userId && members ? (
        <UnassignedPollAlert
          pollId={pollId}
          spaceId={poll.spaceId}
          status={poll.status}
          members={members}
        />
      ) : null}
      {children}
    </PollPageShell>
  );
}

/** Null when the page is about to switch to the poll's space. */
async function loadAssignees(spaceId: string) {
  const [space, members] = await Promise.all([
    loadActiveSpace(),
    loadSpaceMembers(),
  ]);

  return space.id === spaceId
    ? members.map(({ userId, name, image, isOwner }) => ({
        userId,
        name,
        image,
        isOwner,
      }))
    : null;
}
