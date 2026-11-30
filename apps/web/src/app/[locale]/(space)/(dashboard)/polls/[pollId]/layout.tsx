import type React from "react";
import { Suspense } from "react";
import { loadOptionalManagedPoll } from "@/features/poll/loaders";
import { PollPageShell } from "./components/poll-page-shell";
import { PollPageShellSkeleton } from "./components/poll-page-skeleton";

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

  // No poll: the page's notFound() renders the poll 404 without a header.
  if (!data) {
    return children;
  }

  return <PollPageShell data={data}>{children}</PollPageShell>;
}
