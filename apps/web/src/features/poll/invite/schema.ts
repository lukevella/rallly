import * as z from "zod";
import {
  INVITEE_NAME_MAX_LENGTH,
  MAX_EMAIL_INVITES_PER_BATCH,
} from "./constants";

// Normalized before validation so "  Jessie@Example.com " matches the
// citext unique index the same way the stored row does.
export const inviteeEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email());

export const sendPollInvitesSchema = z.object({
  pollId: z.string().min(1),
  invitees: z
    .array(
      z.object({
        email: inviteeEmailSchema,
        name: z.string().trim().min(1).max(INVITEE_NAME_MAX_LENGTH).nullable(),
        source: z.enum([
          "manual",
          "csv",
          "past_invitee",
          "past_participant",
          "contact",
          "contact_group",
        ]),
      }),
    )
    .min(1)
    .max(MAX_EMAIL_INVITES_PER_BATCH),
  /** For reporting: whether there was anyone to suggest. Absent if unknown. */
  hasSuggestions: z.boolean().optional(),
});

export const recordPollInviteOpenSchema = z.object({
  pollId: z.string().min(1),
  token: z.string().min(1),
});

export const revokePollInviteSchema = z.object({
  pollId: z.string().min(1),
  inviteId: z.string().min(1),
});
