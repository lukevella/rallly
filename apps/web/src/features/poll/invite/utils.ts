import { shortUrl } from "@rallly/utils/absolute-url";
import { FREE_EMAIL_INVITES_PER_MONTH } from "@/features/poll/invite/constants";
import { instantToWallTime } from "@/lib/datetime/wall-time";
import type {
  Ballot,
  BallotBreakdownEntry,
  BallotSource,
  BallotTallies,
  BallotViewer,
  BallotVote,
  EmailInviteUsage,
  PollInviteListItem,
} from "./types";

export type PollInviteStatus = "sent" | "opened" | "responded";

/**
 * Revoked invites are filtered out by the read, so they never reach here.
 * Responding always consumes the invite, so a joined participant outranks an
 * open that may or may not have happened first.
 */
export function derivePollInviteStatus(invite: {
  openedAt: Date | null;
  participantId: string | null;
}): PollInviteStatus {
  if (invite.participantId) {
    return "responded";
  }
  if (invite.openedAt) {
    return "opened";
  }
  return "sent";
}

/**
 * The per invitee link, relative. Shared by the email and the host's copy
 * action so the two can never point at different places. The same `token`
 * param carries a response's edit token: once the invitee responds their
 * response takes the invite's token, so this link keeps editing it.
 */
export function getPollInvitePath({
  pollId,
  token,
}: {
  pollId: string;
  token: string;
}) {
  return `/invite/${pollId}?token=${token}`;
}

/** An invite as the host's lists show it: one shape for the page and the API. */
export function toPollInviteListItem({
  pollId,
  invite,
}: {
  pollId: string;
  invite: {
    id: string;
    email: string;
    token: string;
    openedAt: Date | null;
    participantId: string | null;
    createdAt: Date;
    participant: { name: string; createdAt: Date } | null;
  };
}): PollInviteListItem {
  return {
    id: invite.id,
    email: invite.email,
    status: derivePollInviteStatus(invite),
    inviteUrl: shortUrl(getPollInvitePath({ pollId, token: invite.token })),
    sentAt: invite.createdAt,
    response: invite.participant
      ? {
          name: invite.participant.name,
          respondedAt: invite.participant.createdAt,
        }
      : null,
  };
}

/**
 * Narrows the shared ballot to what one viewer may see. Scores stay hidden
 * until the viewer has responded when the poll hides them, and other
 * people's names never leave the server when it hides participants.
 */
export function projectBallot({
  source,
  viewer,
}: {
  source: BallotSource;
  viewer: BallotViewer;
}): Ballot {
  const linked = new Set(viewer.linkedResponseIds);
  const isOwn = (response: BallotSource["responses"][number]) =>
    linked.has(response.id) ||
    (viewer.userId !== null && response.userId === viewer.userId);

  // The response an edit link names comes first, so it is the one the ballot
  // opens. Sort is stable, so the rest stay newest first.
  const ownResponses = source.responses
    .filter(isOwn)
    .sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)))
    .map(({ id, name, votes }) => ({ id, name, votes }));

  const showScores = !source.hideScores || ownResponses.length > 0;

  const tallies: Ballot["tallies"] = showScores
    ? {
        responses: source.responses.map((response) => ({
          id: response.id,
          name:
            isOwn(response) || !source.hideParticipants ? response.name : null,
        })),
        votes: Object.fromEntries(
          source.options.map((option) => [
            option.id,
            source.responses.map(
              (response) => response.votes[option.id] ?? null,
            ),
          ]),
        ),
      }
    : null;

  return {
    pollId: source.pollId,
    timeZone: source.timeZone,
    isDatePoll: source.options.every((option) => option.duration === 0),
    allowTentativeVotes: source.allowTentativeVotes,
    requireParticipantEmail: source.requireParticipantEmail,
    hideParticipants: source.hideParticipants,
    canRespond: source.status === "open",
    options: source.options.map((option) => ({
      id: option.id,
      startTime: option.startTime.toISOString(),
      duration: option.duration,
    })),
    tallies,
    responseCount: source.responses.length,
    ownResponses,
  };
}

export type BallotGroup = { key: string; optionIds: string[] };

/**
 * Time slots grouped by their calendar day in `timeZone`, dates by month.
 * Callers pass "UTC" for date polls and floating time polls, whose stored
 * values are wall times. Order is kept, so groups come out chronological.
 */
export function groupBallotOptions({
  options,
  isDatePoll,
  timeZone,
}: {
  options: Ballot["options"];
  isDatePoll: boolean;
  timeZone: string;
}): BallotGroup[] {
  const groups: BallotGroup[] = [];
  for (const option of options) {
    const wallTime = instantToWallTime(
      new Date(option.startTime),
      isDatePoll ? "UTC" : timeZone,
    );
    const key = wallTime.slice(0, isDatePoll ? 7 : 10);
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      last.optionIds.push(option.id);
    } else {
      groups.push({ key, optionIds: [option.id] });
    }
  }
  return groups;
}

/**
 * How many people can make an option: everyone who said yes or if need be,
 * with the viewer's saved answer swapped for the one they are choosing now.
 * `votes` is the option's column of the tallies.
 */
export function availableCount({
  tallies,
  votes,
  activeResponseId,
  liveVote,
}: {
  tallies: BallotTallies;
  votes: (BallotVote | null)[];
  activeResponseId: string | null;
  liveVote: BallotVote | undefined;
}): number {
  let others = 0;
  for (const [index, vote] of votes.entries()) {
    if (
      vote &&
      vote !== "no" &&
      tallies.responses[index]?.id !== activeResponseId
    ) {
      others += 1;
    }
  }
  return others + (liveVote === "yes" || liveVote === "ifNeedBe" ? 1 : 0);
}

const voteOrder: Record<BallotVote | "none", number> = {
  yes: 0,
  ifNeedBe: 1,
  no: 2,
  none: 3,
};

/**
 * Everyone's answer to one option, yes first and no answer last, with the
 * viewer's saved answer swapped for the one they are choosing now, under
 * `viewerName`.
 */
export function optionBreakdown({
  tallies,
  votes,
  activeResponseId,
  liveVote,
  viewerName,
}: {
  tallies: BallotTallies;
  votes: (BallotVote | null)[];
  activeResponseId: string | null;
  liveVote: BallotVote | undefined;
  viewerName: string;
}): BallotBreakdownEntry[] {
  const others: BallotBreakdownEntry[] = [];
  let saved: BallotVote | null = null;
  let viewerResponded = false;
  for (const [index, response] of tallies.responses.entries()) {
    const vote = votes[index] ?? null;
    if (response.id === activeResponseId) {
      saved = vote;
      viewerResponded = true;
    } else {
      others.push({ responseId: response.id, name: response.name, vote });
    }
  }
  // A saved response still shows, as no answer, until its viewer picks one.
  const viewer: BallotBreakdownEntry[] =
    liveVote || viewerResponded
      ? [
          {
            responseId: activeResponseId ?? "viewer",
            name: viewerName,
            vote: liveVote ?? null,
            viewer: { unsaved: saved !== (liveVote ?? null) },
          },
        ]
      : [];
  return [...viewer, ...others].sort(
    (a, b) => voteOrder[a.vote ?? "none"] - voteOrder[b.vote ?? "none"],
  );
}

/**
 * Whether an option can no longer be attended. Zoned slots compare instants.
 * Floating slots and dates are wall times, read against the viewer's own
 * clock: a date is past once that day has ended where the viewer is.
 */
export function isOptionPast({
  startTime,
  isDatePoll,
  isFloating,
  now,
  viewerTimeZone,
}: {
  startTime: string;
  isDatePoll: boolean;
  isFloating: boolean;
  now: Date;
  viewerTimeZone: string;
}): boolean {
  if (!isDatePoll && !isFloating) {
    return new Date(startTime).getTime() < now.getTime();
  }
  const viewerWallTime = instantToWallTime(now, viewerTimeZone);
  const optionWallTime = startTime.slice(0, 19);
  return isDatePoll
    ? optionWallTime.slice(0, 10) < viewerWallTime.slice(0, 10)
    : optionWallTime < viewerWallTime;
}

/** The answer a click on a row moves to. If need be is skipped when the poll disallows it. */
export function nextVote(
  current: BallotVote | undefined,
  allowTentativeVotes: boolean,
): BallotVote {
  switch (current) {
    case undefined:
    case "no":
      return "yes";
    case "yes":
      return allowTentativeVotes ? "ifNeedBe" : "no";
    case "ifNeedBe":
      return "no";
  }
}

/**
 * A space's monthly invite limit: free gets a flat allowance, Pro is
 * unlimited and meets only the daily cap. Null means no monthly limit, so
 * usage is counted but not capped.
 */
export function getMonthlyEmailInviteLimit({
  enforced,
  tier,
}: {
  enforced: boolean;
  tier: "hobby" | "pro";
}) {
  if (!enforced || tier === "pro") {
    return null;
  }
  return FREE_EMAIL_INVITES_PER_MONTH;
}

/**
 * Whether a space must upgrade before sending any email invite. Free spaces
 * send from their allowance once the quota is enforced; until then there is
 * no allowance to send from.
 */
export function requiresProForEmailInvites({
  enforced,
  tier,
}: {
  enforced: boolean;
  tier: "hobby" | "pro";
}) {
  return (
    tier !== "pro" && getMonthlyEmailInviteLimit({ enforced, tier }) === null
  );
}

/**
 * What a space has spent of its monthly allowance, for display. Null when
 * there is nothing to show: no limit is enforced, or the allowance is zero.
 */
export function toEmailInviteUsage({
  used,
  limit,
  period,
}: {
  used: number;
  limit: number | null;
  /** The first day of the UTC month the usage belongs to. */
  period: Date;
}): EmailInviteUsage | null {
  if (limit === null || limit <= 0) {
    return null;
  }
  return {
    used: Math.min(used, limit),
    limit,
    resetsAt: new Date(
      Date.UTC(period.getUTCFullYear(), period.getUTCMonth() + 1, 1),
    ),
  };
}
