import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TierProvider } from "@/features/billing/client";
import { resolveSpaceTier } from "@/features/billing/utils";
import { PollProvider } from "@/features/poll/client";
import { EditPollLayout } from "@/features/poll/components/edit-poll-layout";
import { loadManagedPoll, loadPollAvailability } from "@/features/poll/loaders";

async function ManagedPollLayout({
  params,
  children,
}: {
  params: Promise<{ urlId: string }>;
  children: React.ReactNode;
}) {
  const { urlId } = await params;
  const { poll, participants, comments } = await loadManagedPoll(urlId);

  // Access is proven against the poll's space, not the active one, so the
  // paid features on this page follow the poll's space too: the server gates
  // them on the same tier.
  return (
    <TierProvider tier={poll.space ? resolveSpaceTier(poll.space.tier) : null}>
      <PollProvider
        poll={poll}
        participants={participants}
        comments={comments}
        viewerRole="admin"
      >
        <EditPollLayout>{children}</EditPollLayout>
      </PollProvider>
    </TierProvider>
  );
}

export default function Layout({
  params,
  children,
}: {
  params: Promise<{ urlId: string }>;
  children: React.ReactNode;
}) {
  return (
    <Suspense>
      <ManagedPollLayout params={params}>{children}</ManagedPollLayout>
    </Suspense>
  );
}

export async function generateMetadata(props: {
  params: Promise<{ urlId: string }>;
}): Promise<Metadata> {
  const { urlId } = await props.params;
  const availability = await loadPollAvailability(urlId);

  if (!availability) {
    notFound();
  }

  return {
    title: availability.title,
  };
}
