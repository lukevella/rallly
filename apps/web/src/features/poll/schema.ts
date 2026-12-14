import * as z from "zod";
import { POLLS_BULK_DELETE_MAX_IDS } from "./constants";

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

export const pollStatusSchema = z.enum([
  "open",
  "closed",
  "scheduled",
  "canceled",
]);

export type PollStatus = z.infer<typeof pollStatusSchema>;

// Defined with the activity vocabulary, which records the reason; kept
// reachable from the poll schema for its other readers.
export {
  type PollClosedReason,
  pollClosedReasonSchema,
} from "@/features/activity/schema";

export const setPollMutedSchema = z.object({
  pollId: z.string(),
  muted: z.boolean(),
});

export const claimGuestPollSchema = z.object({
  pollId: z.string().min(1),
});

export const deletePollSchema = z.object({
  pollId: z.string().min(1),
  /** Where to go once the poll is gone, when the page showed that poll. */
  redirectTo: z.literal("/polls").optional(),
});

const pollIdsSchema = z.array(z.string().min(1)).max(POLLS_BULK_DELETE_MAX_IDS);

/**
 * Either ticked polls, or everything matching the list's filters except the
 * ones unticked. Unlike the list's own params nothing here falls back: a
 * malformed filter is rejected rather than widened.
 */
export const deletePollsSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("some"),
    /** The space whose list was on screen when the delete was confirmed. */
    spaceId: z.string().min(1),
    ids: pollIdsSchema.min(1),
  }),
  z.object({
    mode: z.literal("all"),
    spaceId: z.string().min(1),
    excludedIds: pollIdsSchema,
    /** Absent when the list shows every status. */
    status: pollStatusSchema.optional(),
    q: z.string().min(1).optional(),
    member: z.string().min(1).optional(),
    /** When the list was read; polls changed since are kept. */
    asOf: z.date(),
    /** The number the confirmation showed; never delete more than this. */
    confirmedCount: z.number().int().min(1),
  }),
]);

export type DeletePollsInput = z.infer<typeof deletePollsSchema>;

export const closePollSchema = z.object({
  pollId: z.string(),
});

export const reopenPollSchema = z.object({
  pollId: z.string(),
  /** Email the event's attendees that it's canceled, when the poll was scheduled. */
  notifyParticipants: z.boolean().default(true),
});

export const bookPollSchema = z.object({
  pollId: z.string(),
  optionId: z.string(),
  notify: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("all") }),
    z.object({ mode: z.literal("none") }),
    z.object({
      mode: z.literal("selected"),
      participantIds: z.array(z.string()),
    }),
  ]),
});

export const duplicatePollSchema = z.object({
  pollId: z.string(),
  newTitle: z.string().min(1),
});
