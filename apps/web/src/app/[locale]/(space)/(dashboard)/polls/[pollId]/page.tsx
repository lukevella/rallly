import { redirect } from "next/navigation";
import { Trans } from "react-i18next/TransWithoutContext";
import { loadPollInvites } from "@/features/poll/invite/loaders";
import { toPollInviteListItem } from "@/features/poll/invite/utils";
import { loadAdminPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getTranslation } from "@/i18n/server";
import { PollInvitees } from "./components/poll-invitees";
import { PollPageShell } from "./components/poll-page-shell";
import { PollParticipants } from "./components/poll-participants";
import { PollSections } from "./components/poll-section";
import { PollStatusCard } from "./components/poll-status-card";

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
  const { poll, participants } = data;

  // This page reads within the active space. A poll the host manages
  // elsewhere (another space, or none) opens on the legacy page, which
  // sends only active space polls here.
  if (poll.spaceId !== space.id) {
    redirect(`/poll/${pollId}`);
  }

  const [invites, { t, i18n }] = await Promise.all([
    loadPollInvites(pollId),
    getTranslation(),
  ]);

  const invitedParticipantIds = new Set(
    invites.flatMap((invite) =>
      invite.participantId ? [invite.participantId] : [],
    ),
  );

  const respondents = participants.map((participant) => ({
    ...participant,
    respondedAt: participant.createdAt,
    viaInvite: invitedParticipantIds.has(participant.id),
  }));

  return (
    <PollPageShell data={data}>
      <PollStatusCard
        pollId={poll.id}
        status={poll.status}
        inviteLink={poll.inviteLink}
        event={poll.event}
        floating={poll.timeZone === null}
      />
      <PollSections>
        <PollInvitees
          pollId={poll.id}
          pollStatus={poll.status}
          initialInvites={invites.map((invite) =>
            toPollInviteListItem({ pollId: poll.id, invite }),
          )}
          title={
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="pollInviteesHeading"
              defaults="Invitees"
            />
          }
        />
        {respondents.length > 0 ? (
          <PollParticipants
            participants={respondents}
            title={
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="pollParticipantsHeading"
                defaults="Participants"
              />
            }
          />
        ) : null}
      </PollSections>
    </PollPageShell>
  );
}
