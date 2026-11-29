import { redirect } from "next/navigation";
import { loadAdminPoll, loadPollActivity } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollActivitySection } from "../components/poll-activity";
import { PollPageShell } from "../components/poll-page-shell";

export default async function Page({
  params,
}: {
  params: Promise<{ pollId: string }>;
}) {
  const { pollId } = await params;
  const [data, space] = await Promise.all([
    loadAdminPoll(pollId),
    loadActiveSpace(),
  ]);
  const { poll } = data;

  // Polls outside the active space open on the legacy page, as on Overview.
  if (poll.spaceId !== space.id) {
    redirect(`/poll/${pollId}`);
  }

  // Scoped to the active space, so read only once the poll is known to be in it.
  const activity = await loadPollActivity(pollId);

  return (
    <PollPageShell data={data}>
      <PollActivitySection
        activity={activity}
        comments={data.comments}
        participants={data.participants}
        timeZone={poll.timeZone}
      />
    </PollPageShell>
  );
}
