import { redirect } from "next/navigation";
import { loadAdminPoll, loadPollActivity } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollActivitySection } from "../components/poll-activity";
import { PollPageShell } from "../components/poll-page-shell";
import { SwitchToPollSpace } from "../components/switch-to-poll-space";
import Loading from "./loading";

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

  if (poll.spaceId !== space.id) {
    // Guest and legacy polls belong to no space; the legacy page keeps them.
    if (!poll.spaceId) {
      redirect(`/poll/${pollId}`);
    }
    // loadAdminPoll admits only effective members of the poll's space, so
    // the poll is in another of the user's spaces: switch to it.
    return (
      <SwitchToPollSpace spaceId={poll.spaceId}>
        <Loading />
      </SwitchToPollSpace>
    );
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
