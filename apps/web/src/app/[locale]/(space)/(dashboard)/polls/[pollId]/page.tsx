import { redirect } from "next/navigation";
import { Trans } from "react-i18next/TransWithoutContext";
import {
  loadInviteBallotPreview,
  loadPollInvites,
} from "@/features/poll/invite/loaders";
import { toPollInviteListItem } from "@/features/poll/invite/utils";
import { loadAdminPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getTranslation } from "@/i18n/server";
import { getLocale } from "@/i18n/server/get-locale";
import { getDeviceDateTimeConfig } from "@/lib/datetime/server";
import { InvitePagePreview } from "./components/invite-page-preview";
import { PollDetails } from "./components/poll-details";
import { PollInvitees } from "./components/poll-invitees";
import { PollPageShell } from "./components/poll-page-shell";
import { PollParticipants } from "./components/poll-participants";
import { PollQuickActions } from "./components/poll-quick-actions";
import { PollStatusCard } from "./components/poll-status-card";
import { SwitchToPollSpace } from "./components/switch-to-poll-space";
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
  const { poll, participants } = data;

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

  const [invites, ballot, { t, i18n }, locale, deviceDateTime] =
    await Promise.all([
      loadPollInvites(pollId),
      loadInviteBallotPreview(pollId),
      getTranslation(),
      getLocale(),
      getDeviceDateTimeConfig(),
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
      {/* The actions sit close to the card they act on. */}
      <div className="flex flex-col gap-4">
        <PollQuickActions
          pollId={poll.id}
          pollStatus={poll.status}
          inviteLink={poll.inviteLink}
        />
        <PollStatusCard
          pollId={poll.id}
          status={poll.status}
          inviteLink={poll.inviteLink}
          event={poll.event}
          floating={poll.timeZone === null}
          details={<PollDetails poll={poll} />}
          preview={
            ballot ? (
              <InvitePagePreview
                poll={poll}
                ballot={ballot}
                inviteLink={poll.inviteLink}
                dateTime={{ locale, ...deviceDateTime }}
              />
            ) : null
          }
        />
      </div>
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
      <PollParticipants
        participants={respondents}
        title={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="pollResponsesHeading"
            defaults="Responses"
          />
        }
      />
    </PollPageShell>
  );
}
