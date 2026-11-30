import { redirect } from "next/navigation";
import { loadPollInvites } from "@/features/poll/invite/loaders";
import { loadAdminPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollExport } from "../components/poll-export";
import { PollPageShell } from "../components/poll-page-shell";
import { PollResults } from "../components/poll-results";
import { PollStatusCard } from "../components/poll-status-card";
import { SwitchToPollSpace } from "../components/switch-to-poll-space";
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
