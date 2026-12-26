import { redirect } from "next/navigation";
import { Suspense } from "react";
import { loadAdminPoll } from "@/features/poll/loaders";

async function PollRedirect({
  params,
}: {
  params: Promise<{ urlId: string }>;
}): Promise<React.ReactNode> {
  const { urlId } = await params;
  const { poll } = await loadAdminPoll(urlId);

  redirect(`/polls/${poll.id}`);
}

/**
 * Guests used to manage their polls here, and old emails and bookmarks still
 * link to it. The poll's page sends a guest to log in.
 */
export default function Page({
  params,
}: {
  params: Promise<{ urlId: string }>;
}) {
  return (
    <Suspense>
      <PollRedirect params={params} />
    </Suspense>
  );
}
