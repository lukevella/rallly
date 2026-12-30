import { resolveSpaceTier } from "@/features/billing/utils";
import type { SpaceTier } from "@/features/space/schema";

/**
 * Every kind of email Rallly sends to the participants and invitees of a
 * space's polls and events. Emails to the host and members are not
 * participant emails and always go.
 */
export type ParticipantEmailKind =
  | "poll_invite"
  | "response_confirmation"
  | "response_edit_links"
  | "event_invite"
  | "event_cancellation"
  | "event_rsvp_confirmation";

/**
 * The emails that stop when a space turns on self-managed participant
 * emails. This list is the switch, not a description of it: Rallly keeps
 * sending any kind that is left out. The webhook event that replaces each one
 * is documented for integrators in
 * apps/docs/api-reference/webhooks/self-managed-emails.mdx, so change both
 * together.
 */
export const SELF_MANAGED_PARTICIPANT_EMAILS: readonly ParticipantEmailKind[] =
  [
    "poll_invite",
    "response_confirmation",
    "response_edit_links",
    // Includes the invites the host's calendar provider sends for Rallly.
    "event_invite",
    "event_cancellation",
    // No webhook event yet: public event pages are unreleased.
    "event_rsvp_confirmation",
  ];

/**
 * Whether Rallly sends this participant email for a space. The setting only
 * holds while the space is on Pro: webhooks stop with the plan, so a space
 * that downgrades would otherwise leave its participants with no emails.
 */
export function sendsParticipantEmail(
  kind: ParticipantEmailKind,
  space:
    | { tier: SpaceTier; selfManagedParticipantEmails: boolean }
    | null
    | undefined,
) {
  if (
    !space?.selfManagedParticipantEmails ||
    resolveSpaceTier(space.tier) !== "pro"
  ) {
    return true;
  }
  return !SELF_MANAGED_PARTICIPANT_EMAILS.includes(kind);
}
