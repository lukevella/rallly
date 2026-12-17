export const MAX_POLL_OPTIONS = 100;

export const MAX_PARTICIPANTS = 1000;

// Display order of the built-in vote types.
export const VOTE_TYPES = ["yes", "ifNeedBe", "no"] as const;

export type VoteType = (typeof VOTE_TYPES)[number];

const YES_NO_VOTE_TYPES = ["yes", "no"] as const;

// The vote types a poll offers. Dropping the tentative option leaves a plain
// yes/no poll; existing "ifNeedBe" votes cast before the option was turned off
// are unaffected and still render.
export const getVoteTypes = (
  allowTentativeVotes: boolean,
): readonly VoteType[] =>
  allowTentativeVotes ? VOTE_TYPES : YES_NO_VOTE_TYPES;

/** The most polls one bulk delete can name, ticked or unticked. */
export const POLLS_BULK_DELETE_MAX_IDS = 1000;

// Descriptions are Markdown pushed raw into the iCal DESCRIPTION. RFC 5545 sets
// no length limit; the binding constraint is Google Calendar, which caps the
// DESCRIPTION around 8192 chars. 8000 sits just under that and covers every
// existing poll — including long institutional event invites — so no real
// content is rejected.
export const MAX_POLL_TITLE_LENGTH = 255;
export const MAX_POLL_DESCRIPTION_LENGTH = 8000;

// Comment content ships in the new-comment notification email, so it must be
// bounded. Prod p90 is ~200 chars; legitimate long comments reach ~2000.
export const MAX_COMMENT_LENGTH = 2000;

// Flows into the email subject line.
export const MAX_COMMENT_AUTHOR_NAME_LENGTH = 100;

// Response notes ship in the new-participant notification email, so they must
// be bounded. A note is short context alongside a response, not discussion.
export const MAX_RESPONSE_NOTE_LENGTH = 500;
