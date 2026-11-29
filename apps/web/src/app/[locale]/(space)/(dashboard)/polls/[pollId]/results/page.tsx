import { redirect } from "next/navigation";
import { loadPollInvites } from "@/features/poll/invite/loaders";
import { loadAdminPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollExport } from "../components/poll-export";
import { PollPageShell } from "../components/poll-page-shell";
import { PollResults } from "../components/poll-results";
import { PollStatusCard } from "../components/poll-status-card";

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

  // Polls outside the active space open on the legacy page, as on Overview.
  if (poll.spaceId !== space.id) {
    redirect(`/poll/${pollId}`);
  }

  const invitedParticipantIds = new Set(
    invites.flatMap((invite) =>
      invite.participantId ? [invite.participantId] : [],
    ),
  );

  return (
    <PollPageShell data={data}>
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
    </PollPageShell>
  );
}
