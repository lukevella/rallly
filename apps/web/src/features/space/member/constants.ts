import type { MemberContentSummary } from "./types";

export const emptyMemberContentSummary: MemberContentSummary = {
  active: {
    polls: 0,
    events: 0,
    eventTypes: 0,
    sheets: 0,
    contacts: 0,
    contactGroups: 0,
  },
  finished: { polls: 0, events: 0 },
  activeEventsWithVideoCall: 0,
};

/** The value of a list's member filter for content nobody is assigned to. */
export const UNASSIGNED_MEMBER = "unassigned";
