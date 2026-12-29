import { cookies } from "next/headers";
import { CalendarConnectionFlash } from "@/features/calendars/components/calendar-connection-flash";
import { loadPollInvites } from "@/features/poll/invite/loaders";
import {
  loadManagedPoll,
  loadOptionalParticipantContactGroups,
  loadPollCalendar,
} from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { PollExport } from "../components/poll-export";
import { PollAdminProvider } from "../components/poll-page-shell";
import { PollResults } from "../components/poll-results";
import { PollSpaceGate } from "../components/poll-space-gate";
import { PollStatusCard } from "../components/poll-status-card";
import {
  parseResultsSort,
  parseResultsView,
  RESULTS_SORT_COOKIE,
  RESULTS_VIEW_COOKIE,
} from "../components/results-view-cookie";
import Loading from "./loading";

export default async function Page({
  params,
}: {
  params: Promise<{ pollId: string }>;
}) {
  const { pollId } = await params;
  const [data, space, invites, contactGroups, calendar, cookieStore] =
    await Promise.all([
      loadManagedPoll(pollId),
      loadActiveSpace(),
      loadPollInvites(pollId),
      loadOptionalParticipantContactGroups(pollId),
      loadPollCalendar(pollId),
      cookies(),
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

  const invitedParticipantIds = new Set(
    invites.flatMap((invite) =>
      invite.participantId ? [invite.participantId] : [],
    ),
  );

  return (
    <PollAdminProvider data={data}>
      <CalendarConnectionFlash />
      <PollStatusCard
        pollId={poll.id}
        status={poll.status}
        inviteLink={poll.inviteLink}
        event={poll.event}
        floating={poll.floating}
        showInviteLink={false}
      />
      <PollResults
        options={poll.options}
        participants={data.participants.map((participant) => ({
          ...participant,
          respondedAt: participant.createdAt,
          viaInvite: invitedParticipantIds.has(participant.id),
        }))}
        contactGroups={contactGroups}
        floating={poll.floating}
        calendar={calendar}
        canPick={poll.status !== "scheduled"}
        savedView={
          parseResultsView(cookieStore.get(RESULTS_VIEW_COOKIE)?.value) ??
          "list"
        }
        savedSort={
          parseResultsSort(cookieStore.get(RESULTS_SORT_COOKIE)?.value) ??
          "popularity"
        }
      />
      <PollExport />
    </PollAdminProvider>
  );
}
