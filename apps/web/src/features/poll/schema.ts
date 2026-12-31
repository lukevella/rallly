import * as z from "zod";
import { pollConferencingSchema } from "@/features/conferencing/schema";
import { normalizeTimeZone } from "@/lib/datetime/utils";
import { isWallTime } from "@/lib/datetime/wall-time";
import {
  MAX_POLL_DESCRIPTION_LENGTH,
  POLLS_BULK_DELETE_MAX_IDS,
} from "./constants";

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

// A falsy poll timeZone means "floating". Clients historically sent "" for
// floating time polls; normalize it to null at the boundary so it can never
// be persisted. undefined must pass through untouched: in `updatePollSchema` it means
// "leave the current value unchanged".
//
// Not `timezoneSchema`: that one rejects non-geographic zones, and the web
// client falls back to "UTC" when the browser's zone can't be detected. The
// value is validated but kept as sent, so an unchanged zone never reads as an
// edit against the spelling already stored.
export const timeZoneInput = z
  .string()
  .transform((value, ctx) => {
    if (!value) {
      return null;
    }
    if (!normalizeTimeZone(value)) {
      ctx.issues.push({
        code: "custom",
        message: "Must be a valid IANA timezone",
        input: value,
      });
      return z.NEVER;
    }
    return value;
  })
  .nullish();

const wallTimeMessage = "Must be YYYY-MM-DD or YYYY-MM-DDTHH:mm[:ss]";

// An unreadable option date would otherwise reach Prisma as an Invalid Date
// and fail the request with a 500 instead of a 400.
export const wallTimeInput = z.string().refine(isWallTime, wallTimeMessage);

// An option added by an edit: a date, or a time slot as "start/end".
export const encodedOptionInput = z.string().refine((value) => {
  const [start, end, ...rest] = value.split("/");
  return (
    rest.length === 0 &&
    isWallTime(start) &&
    (end === undefined || isWallTime(end))
  );
}, wallTimeMessage);

const collapseNewlines = (s: string) => s.replace(/\n{3,}/g, "\n\n");

const pollDescriptionInput = z
  .string()
  .trim()
  .max(MAX_POLL_DESCRIPTION_LENGTH)
  .transform(collapseNewlines)
  .optional();

/** When participants can see how many votes each option has. */
export const resultsVisibilitySchema = z.enum([
  "always",
  "afterResponse",
  "never",
]);

export type ResultsVisibility = z.infer<typeof resultsVisibilitySchema>;

export const createPollSchema = z.object({
  title: z.string().trim().min(1),
  timeZone: timeZoneInput,
  displayTimeZone: timeZoneInput,
  location: z.string().trim().optional(),
  conferencing: pollConferencingSchema.optional(),
  description: pollDescriptionInput,
  hideParticipants: z.boolean().optional(),
  resultsVisibility: resultsVisibilitySchema.optional(),
  // Sent by pages loaded before resultsVisibility existed.
  hideScores: z.boolean().optional(),
  disableComments: z.boolean().optional(),
  allowTentativeVotes: z.boolean().optional(),
  requireParticipantEmail: z.boolean().optional(),
  // Optional so a page loaded before the field existed can still create
  // a poll; the form requires it of guests.
  recoveryEmail: z.email().optional(),
  options: z
    .object({
      startDate: wallTimeInput,
      endDate: wallTimeInput.optional(),
    })
    .array()
    .min(1),
});

export type CreatePollInput = z.output<typeof createPollSchema>;

export const updatePollSchema = z.object({
  pollId: z.string(),
  title: z.string().trim().optional(),
  timeZone: timeZoneInput,
  displayTimeZone: timeZoneInput,
  location: z.string().trim().optional(),
  // Omitted leaves it unchanged; null removes it.
  conferencing: pollConferencingSchema.nullable().optional(),
  description: pollDescriptionInput,
  optionsToDelete: z.string().array().optional(),
  optionsToAdd: encodedOptionInput.array().optional(),
  hideParticipants: z.boolean().optional(),
  disableComments: z.boolean().optional(),
  allowTentativeVotes: z.boolean().optional(),
  resultsVisibility: resultsVisibilitySchema.optional(),
  // Sent by pages loaded before resultsVisibility existed.
  hideScores: z.boolean().optional(),
  requireParticipantEmail: z.boolean().optional(),
});

export type UpdatePollInput = z.output<typeof updatePollSchema>;

export const closePollSchema = z.object({
  pollId: z.string(),
});

export const assignPollSchema = z.object({
  pollId: z.string(),
  /** The member who becomes the organizer. */
  userId: z.string(),
  /** The organizer the user saw, null for nobody. Refused if it changed since. */
  currentUserId: z.string().nullable(),
  /** Where to go when the assignment ends the user's access to the poll. */
  redirectTo: z.literal("/polls").optional(),
});

export const reopenPollSchema = z.object({
  pollId: z.string(),
  /**
   * The event of the scheduled poll the user saw, left out for a closed one.
   * The reopen is refused if the poll is now scheduled differently.
   */
  eventId: z.string().nullable().optional(),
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
  // Missing from a page loaded before the option existed, which reads as off.
  showGuestList: z.boolean().optional(),
  // The poll owner's calendar to add the event to, null for none. Left out,
  // their default is used if there is one.
  calendarId: z.string().min(1).nullable().optional(),
});

export const duplicatePollSchema = z.object({
  pollId: z.string(),
  newTitle: z.string().min(1),
});
