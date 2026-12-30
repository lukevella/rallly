import { resolveSpaceTier } from "@/features/billing/utils";
import type { SpaceTier } from "@/features/space/schema";
import type { WebhookEventType } from "@/features/webhook/schema";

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

type SelfManagedParticipantEmail = {
  kind: ParticipantEmailKind;
  /**
   * The webhook event that tells the space to send its own version, or null
   * when no event does and the participant hears nothing.
   */
  event: WebhookEventType | null;
};

/**
 * The emails that stop when a space turns on self-managed participant
 * emails. This list is the switch, not a description of it: Rallly keeps
 * sending any kind that is left out, and the Advanced settings page lists
 * what is here.
 */
export const SELF_MANAGED_PARTICIPANT_EMAILS: readonly SelfManagedParticipantEmail[] =
  [
    { kind: "poll_invite", event: "poll.invite.created" },
    { kind: "response_confirmation", event: "poll.participant.created" },
    {
      kind: "response_edit_links",
      event: "poll.participant.edit_link_requested",
    },
    // Includes the invites the host's calendar provider sends for Rallly.
    { kind: "event_invite", event: "poll.scheduled" },
    // Only reopening the poll sends an event. Canceling from the events list
    // or by removing the host from the space does not.
    { kind: "event_cancellation", event: "poll.reopened" },
    { kind: "event_rsvp_confirmation", event: null },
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
  return !SELF_MANAGED_PARTICIPANT_EMAILS.some((email) => email.kind === kind);
}
