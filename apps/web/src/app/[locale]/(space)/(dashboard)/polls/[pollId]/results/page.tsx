import { loadPollInvites } from "@/features/poll/invite/loaders";
import { loadAdminPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollExport } from "../components/poll-export";
import { PollAdminProvider } from "../components/poll-page-shell";
import { PollResults } from "../components/poll-results";
import { PollSpaceGate } from "../components/poll-space-gate";
import { PollStatusCard } from "../components/poll-status-card";
import Loading from "./loading";

export default async function Page({
  params,
}: {
  params: Promise<{ pollId: string }>;
}) {
  const { pollId } = await params;
  const [data, space, invites] = await Promise.all([
    loadAdminPoll(pollId),
    loadActiveSpace(),
    loadPollInvites(pollId),
  ]);
  const { poll } = data;

  // loadAdminPoll admits only effective members of the poll's space, or
  // the creator of a poll in no space, so the poll is the user's to bring
  // into the active space.
  if (poll.spaceId !== space.id) {
    return (
      <PollSpaceGate spaceId={poll.spaceId}>
        <Loading />
      </PollSpaceGate>
    );
  }

  const invitedParticipantIds = new Set(
    invites.flatMap((invite) =>
      invite.participantId ? [invite.participantId] : [],
    ),
  );

  return (
    <PollAdminProvider data={data}>
      <PollStatusCard
        pollId={poll.id}
        status={poll.status}
        inviteLink={poll.inviteLink}
        event={poll.event}
        floating={poll.timeZone === null}
        showInviteLink={false}
      />
      <PollResults
        options={poll.options}
        participants={data.participants.map((participant) => ({
          ...participant,
          respondedAt: participant.createdAt,
          viaInvite: invitedParticipantIds.has(participant.id),
        }))}
        timeZone={poll.timeZone}
        canPick={poll.status !== "scheduled"}
      />
      <PollExport />
    </PollAdminProvider>
  );
}
