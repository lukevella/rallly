import { loadManagedPoll, loadPollActivity } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollActivitySection } from "../components/poll-activity";
import { PollAdminProvider } from "../components/poll-page-shell";
import { PollSpaceGate } from "../components/poll-space-gate";
import Loading from "./loading";

export default async function Page({
  params,
}: {
  params: Promise<{ pollId: string }>;
}) {
  const { pollId } = await params;
  const [data, space] = await Promise.all([
    loadManagedPoll(pollId),
    loadActiveSpace(),
  ]);
  const { poll } = data;

  // loadManagedPoll admits only effective members of the poll's space, or
  // the creator of a poll in no space, so the poll is the user's to bring
  // into the active space.
  if (poll.spaceId !== space.id) {
    return (
      <PollSpaceGate spaceId={poll.spaceId}>
        <Loading />
      </PollSpaceGate>
    );
  }

  // Scoped to the active space, so read only once the poll is known to be in it.
  const activity = await loadPollActivity(pollId);

  return (
    <PollAdminProvider data={data}>
      <PollActivitySection
        activity={activity}
        comments={data.comments}
        participants={data.participants}
        timeZone={poll.timeZone}
      />
    </PollAdminProvider>
  );
}
