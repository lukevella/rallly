import type { CalendarAccount } from "@/features/calendars/types";
import type { PollConferencing } from "@/features/conferencing/schema";
import type { VoteType } from "@/features/poll/constants";
import type {
  PollClosedReason,
  PollStatus,
  ResultsVisibility,
} from "@/features/poll/schema";
import type { SpaceTier } from "@/features/space/schema";

export type PollUnavailableReason = "deleted" | "removed";

export type PollDetails = {
  id: string;
  title: string;
  location: string | null;
  conferencing: PollConferencing | null;
  description: string | null;
  createdAt: Date;
  status: PollStatus;
  closedReason: PollClosedReason | null;
  hideParticipants: boolean;
  disableComments: boolean;
  allowTentativeVotes: boolean;
  resultsVisibility: ResultsVisibility;
  requireParticipantEmail: boolean;
  muted: boolean;
  timeZone: string | null;
  displayTimeZone: string | null;
  floating: boolean;
  userId: string | null;
  spaceId: string | null;
  options: { id: string; startTime: Date; duration: number }[];
  user: { id: string; name: string; image: string | null } | null;
  space: {
    name: string;
    image: string | null;
    tier: SpaceTier;
    showBranding: boolean;
    hideAttribution: boolean;
    primaryColor: string | null;
  } | null;
  event: {
    id: string;
    start: Date;
    duration: number;
    status: string;
    conferencingUri: string | null;
  } | null;
  inviteLink: string;
};

export type Vote = { optionId: string; type: VoteType };

export type PollParticipant = {
  id: string;
  name: string;
  email: string | null;
  userId: string | null;
  note: string | null;
  image: string | null;
  createdAt: Date;
  votes: Vote[];
  /** Identity withheld from this viewer (hidden participants setting). */
  hidden: boolean;
  /** The response's edit link; only the host's list carries it. */
  editUrl: string | null;
};

export type PollComment = {
  id: string;
  content: string;
  authorName: string;
  userId: string | null;
  createdAt: Date;
};

/** What finalizing can do in the poll owner's Google Calendar. */
export type PollCalendar = {
  /** Only the owner picks a calendar. For anyone else it is their default. */
  isOwner: boolean;
  /** The owner has a default calendar that finalizing can add the event to. */
  hasDefault: boolean;
  /** The calendars to pick from. Empty for anyone but the owner. */
  accounts: CalendarAccount[];
  /** The owner has chosen calendars to check for conflicts. False for others. */
  checksConflicts: boolean;
  /** The owner could pick one after connecting a calendar account. */
  canConnect: boolean;
  /** The one picked to begin with. Null for anyone but the owner. */
  defaultCalendarId: string | null;
  /** Participants are invited. Off where the space sends its own emails. */
  sendsInvites: boolean;
};
