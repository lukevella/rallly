import { cookies } from "next/headers";
import { Trans } from "react-i18next/TransWithoutContext";
import { CalendarConnectionFlash } from "@/features/calendars/components/calendar-connection-flash";
import { InvitePagePreview } from "@/features/poll/components/invite-page-preview";
import { PollDetails } from "@/features/poll/components/poll-details";
import {
  loadEmailInviteUsage,
  loadPollInvites,
} from "@/features/poll/invite/loaders";
import { toPollInviteListItem } from "@/features/poll/invite/utils";
import {
  loadManagedPoll,
  loadOptionalParticipantContactGroups,
  loadPollCalendar,
} from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getTranslation } from "@/i18n/server";
import { PollInvitees } from "./components/poll-invitees";
import { PollAdminProvider } from "./components/poll-page-shell";
import { PollParticipants } from "./components/poll-participants";
import { PollQuickActions } from "./components/poll-quick-actions";
import { PollSpaceGate } from "./components/poll-space-gate";
import { PollStatusCard } from "./components/poll-status-card";
import { TableViewAlert } from "./components/table-view-alert";
import { TABLE_VIEW_ALERT_DISMISSED_COOKIE } from "./components/table-view-alert-cookie";
import { TopDates } from "./components/top-dates";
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
  const { poll, participants } = data;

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

  const [
    invites,
    contactGroups,
    inviteUsage,
    calendar,
    { t, i18n },
    cookieStore,
  ] = await Promise.all([
    loadPollInvites(pollId),
    loadOptionalParticipantContactGroups(pollId),
    loadEmailInviteUsage(),
    loadPollCalendar(pollId),
    getTranslation(),
    cookies(),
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
    <PollAdminProvider data={data}>
      <CalendarConnectionFlash />
      {/* The actions sit close to the card they act on. */}
      <div className="flex flex-col gap-4">
        <PollQuickActions
          pollId={poll.id}
          pollStatus={poll.status}
          inviteLink={poll.inviteLink}
          inviteUsage={inviteUsage}
        />
        <PollStatusCard
          pollId={poll.id}
          status={poll.status}
          inviteLink={poll.inviteLink}
          event={poll.event}
          floating={poll.floating}
          details={
            <PollDetails
              allowTentativeVotes={poll.allowTentativeVotes}
              requireParticipantEmail={poll.requireParticipantEmail}
              disableComments={poll.disableComments}
              hideParticipants={poll.hideParticipants}
              resultsVisibility={poll.resultsVisibility}
              convertsTimeZones={
                poll.options.some((option) => option.duration > 0) &&
                !poll.floating &&
                !poll.displayTimeZone
              }
            />
          }
          preview={<InvitePagePreview inviteLink={poll.inviteLink} />}
        />
      </div>
      {respondents.length > 0 ? (
        <TopDates
          options={poll.options}
          participants={respondents}
          floating={poll.floating}
          calendar={calendar}
        />
      ) : null}
      <PollInvitees
        pollId={poll.id}
        pollStatus={poll.status}
        inviteUsage={inviteUsage}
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
      {respondents.length > 0 &&
      !cookieStore.has(TABLE_VIEW_ALERT_DISMISSED_COOKIE) ? (
        <TableViewAlert pollId={poll.id} spaceId={poll.spaceId} />
      ) : null}
      <PollParticipants
        participants={respondents}
        contactGroups={contactGroups}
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
    </PollAdminProvider>
  );
}
