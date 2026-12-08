import { shortUrl } from "@rallly/utils/absolute-url";
import {
  FREE_EMAIL_INVITES,
  INVITEE_NAME_MAX_LENGTH,
} from "@/features/poll/invite/constants";
import { inviteeEmailSchema } from "@/features/poll/invite/schema";
import { parseCsv } from "@/lib/csv";
import { instantToWallTime } from "@/lib/datetime/wall-time";
import type {
  Ballot,
  BallotBreakdownEntry,
  BallotSource,
  BallotTallies,
  BallotViewer,
  BallotVote,
  EmailInviteUsage,
  InviteSuggestion,
  PollInvitee,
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
    name: string | null;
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
    name: invite.name ?? invite.participant?.name ?? null,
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
    displayTimeZone: source.displayTimeZone,
    floating: source.floating,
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
 * How many email invites a space's plan allows: free gets a one time
 * allowance, Pro is unlimited and meets only the daily cap. Null means no
 * limit, so usage is counted but not capped.
 */
export function getEmailInviteLimit({
  tier,
}: {
  /** Resolved: without billing every space is Pro, so nothing is capped. */
  tier: "hobby" | "pro";
}) {
  return tier === "pro" ? null : FREE_EMAIL_INVITES;
}

/**
 * What has been spent of the free allowance, for display. Null when there is
 * nothing to show: no limit, or the allowance is zero.
 */
export function toEmailInviteUsage({
  used,
  limit,
}: {
  used: number;
  limit: number | null;
}): EmailInviteUsage | null {
  if (limit === null || limit <= 0) {
    return null;
  }
  return { used: Math.min(used, limit), limit };
}

function toInviteeName(value: string | undefined) {
  return value?.trim().slice(0, INVITEE_NAME_MAX_LENGTH).trim() || null;
}

/**
 * The people in text a host typed or pasted: addresses separated by commas,
 * semicolons or whitespace, and the "Name <address>" form mail apps copy.
 * Whatever isn't an address comes back in `invalid`, to be corrected.
 */
export function parseInviteeText(text: string) {
  const invitees: PollInvitee[] = [];
  const invalid: string[] = [];
  const add = (value: string, name: string | null) => {
    const email = inviteeEmailSchema.safeParse(value);
    if (email.success) {
      invitees.push({ email: email.data, name });
    } else {
      invalid.push(value);
    }
  };

  // A named address, or a run of text up to the next separator.
  const entries = text.matchAll(
    /(?:"([^"]*)"|([^<>,;"\r\n\t]*))\s*<([^<>]*)>|[^\s,;]+/g,
  );
  for (const [entry, quotedName, name, address] of entries) {
    if (address === undefined) {
      add(entry, null);
      continue;
    }
    // Quotes mark all of it as the name, even when it reads as an address.
    if (quotedName !== undefined) {
      const isOwnAddress =
        quotedName.trim().toLowerCase() === address.trim().toLowerCase();
      add(address, isOwnAddress ? null : toInviteeName(quotedName));
      continue;
    }
    // Addresses separated by spaces can precede a name: "a@b.co Sam <c@d.co>".
    const words = (name ?? "").split(/\s+/).filter(Boolean);
    const nameWords = words.filter((word) => {
      const isAddress = inviteeEmailSchema.safeParse(word).success;
      if (isAddress && word.toLowerCase() !== address.trim().toLowerCase()) {
        add(word, null);
      }
      return !isAddress;
    });
    add(address, toInviteeName(nameWords.join(" ")));
  }
  return { invitees, invalid };
}

/**
 * Valid addresses, normalized, most recently seen first. Participants type
 * theirs in any case, and older responses hold some that aren't addresses.
 */
export function rankEmails(entries: { email: string; lastSeenAt: Date }[]) {
  const emails = entries
    .toSorted((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
    .flatMap(({ email }) => inviteeEmailSchema.safeParse(email).data ?? []);
  return [...new Set(emails)];
}

/**
 * One entry per address, in the order given. `invites` and `participants` are
 * newest first: the latest name a host gave wins, then the latest one on a
 * response.
 */
export function toInviteSuggestions({
  emails,
  invites,
  participants,
}: {
  emails: string[];
  invites: {
    email: string;
    name: string | null;
    participant: { name: string } | null;
  }[];
  participants: { email: string | null; name: string }[];
}): InviteSuggestion[] {
  const invitesByEmail = Map.groupBy(invites, ({ email }) =>
    email.toLowerCase(),
  );
  const participantsByEmail = Map.groupBy(participants, ({ email }) =>
    email?.toLowerCase(),
  );
  return emails.map((email) => {
    const own = invitesByEmail.get(email) ?? [];
    const name =
      own.find((invite) => invite.name)?.name ??
      participantsByEmail.get(email)?.[0]?.name ??
      own.find((invite) => invite.participant)?.participant?.name;
    return {
      email,
      name: toInviteeName(name),
      source: own.length > 0 ? "past_invitee" : "past_participant",
    };
  });
}

const emailHeaders = ["email", "emailaddress", "mail"];
const nameHeaders = ["name", "fullname", "displayname"];

/**
 * The people in a CSV file, one per row. Columns are found by their header;
 * without one, the email column is the first that holds an address, and the
 * other of two columns is the name. Addresses are normalized but not all are
 * valid: the host sees the bad ones rather than losing them silently.
 */
export function parseInviteesCsv(text: string): PollInvitee[] {
  const rows = parseCsv(text);
  const isEmail = (value: string) =>
    inviteeEmailSchema.safeParse(value).success;
  const headers = (rows[0] ?? []).map((header) =>
    header.toLowerCase().replace(/[^\p{L}]/gu, ""),
  );

  let emailColumn = headers.findIndex((header) =>
    emailHeaders.includes(header),
  );
  if (emailColumn === -1) {
    emailColumn =
      rows.find((row) => row.some(isEmail))?.findIndex(isEmail) ?? -1;
  }
  if (emailColumn === -1) {
    return [];
  }

  let nameColumn = headers.findIndex((header) => nameHeaders.includes(header));
  if (nameColumn === -1 && headers.length === 2) {
    nameColumn = 1 - emailColumn;
  }

  // An "@" makes it someone's mistyped address, not a header in a language
  // the lists above don't cover.
  const hasHeader = !rows[0][emailColumn]?.includes("@");
  return rows.slice(hasHeader ? 1 : 0).flatMap((row) => {
    const email = row[emailColumn]?.toLowerCase();
    return email ? [{ email, name: toInviteeName(row[nameColumn]) }] : [];
  });
}
