import type { PollInviteStatus } from "@/features/poll/invite/utils";

export type PollInviteListItem = {
  id: string;
  email: string;
  /** What the host called them, else the name on their response. */
  name: string | null;
  status: PollInviteStatus;
  inviteUrl: string;
  sentAt: Date;
  /** Set once the invitee responds, from their response. */
  response: { name: string; respondedAt: Date } | null;
};

/** Email invites spent from the free allowance. */
export type EmailInviteUsage = {
  used: number;
  limit: number;
};

/** Who a pending invite was sent to, to prefill their response. */
export type PollInvitee = {
  email: string;
  /** Null when the host gave no name. */
  name: string | null;
};

/**
 * How the host added someone to the list: typed or pasted, from a file, or
 * from the suggestions.
 */
export type InviteeSource =
  | "manual"
  | "csv"
  | "past_invitee"
  | "past_participant"
  | "contact"
  | "contact_group";

/** A contact, or someone from another poll, the host may want to invite. */
export type InviteSuggestion = PollInvitee & {
  /**
   * `contact` whether or not they were in another poll; `past_participant`
   * when they responded without ever being invited.
   */
  source: Extract<
    InviteeSource,
    "contact" | "past_invitee" | "past_participant"
  >;
};

export type InviteSuggestions = {
  people: InviteSuggestion[];
  /** Contact groups, which are invited as one. */
  groups: { id: string; name: string; contactCount: number }[];
  /** Whether searching can find contacts, who aren't listed without a query. */
  hasContacts: boolean;
};

export type BallotVote = "yes" | "ifNeedBe" | "no";

/**
 * Everything the invite ballot needs that is the same for every viewer.
 * Carries no email, note or token, so it can be cached across viewers.
 */
export type BallotSource = {
  pollId: string;
  status: "open" | "closed" | "scheduled" | "canceled";
  /** Set when the organizer pinned the zone every viewer starts in. */
  displayTimeZone: string | null;
  /** Legacy wall times, shown as stored and never converted. */
  floating: boolean;
  hideParticipants: boolean;
  hideScores: boolean;
  allowTentativeVotes: boolean;
  requireParticipantEmail: boolean;
  /** Ordered by start time. */
  options: { id: string; startTime: Date; duration: number }[];
  /** Newest first. */
  responses: {
    id: string;
    name: string;
    userId: string | null;
    createdAt: Date;
    votes: Record<string, BallotVote>;
  }[];
};

/** Who is looking: their session user and the responses their link names. */
export type BallotViewer = {
  userId: string | null;
  linkedResponseIds: string[];
  /** The notes the viewer left on their own responses, by response id. */
  notes: Record<string, string>;
};

/** Everyone's answers, with each person listed once however many options there are. */
export type BallotTallies = {
  /** Newest first. A name is null when the poll hides participants and the response is not the viewer's. */
  responses: { id: string; name: string | null }[];
  /** Per option, each response's answer in the order of `responses`; null where it has none. */
  votes: Record<string, (BallotVote | null)[]>;
};

/** A row of an option's breakdown. `viewer` marks the person looking at it. */
export type BallotBreakdownEntry = {
  responseId: string;
  name: string | null;
  /** Null when they haven't answered this option. */
  vote: BallotVote | null;
  /** `unsaved` while their answer differs from the one on record. */
  viewer?: { unsaved: boolean };
};

/** The ballot as one viewer may see it. */
export type Ballot = {
  pollId: string;
  displayTimeZone: string | null;
  floating: boolean;
  isDatePoll: boolean;
  allowTentativeVotes: boolean;
  requireParticipantEmail: boolean;
  /** Other people's names are withheld, so there is no one to list. */
  hideParticipants: boolean;
  canRespond: boolean;
  options: { id: string; startTime: string; duration: number }[];
  /** Null when the poll hides scores from this viewer. */
  tallies: BallotTallies | null;
  /** How many responses the poll has, the bar each option is measured against. */
  responseCount: number;
  /** The response an edit link names first, then newest first. */
  ownResponses: {
    id: string;
    name: string;
    /** What they wrote to the organizer, or null when they left no note. */
    note: string | null;
    votes: Record<string, BallotVote>;
  }[];
};
