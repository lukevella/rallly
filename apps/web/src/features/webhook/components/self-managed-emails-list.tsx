import { Badge } from "@rallly/ui/badge";
import type { ParticipantEmailKind } from "@/emails/participants";
import { SELF_MANAGED_PARTICIPANT_EMAILS } from "@/emails/participants";
import { Trans } from "@/i18n/client";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

/**
 * Switches rather than lookups keyed by kind: i18n keys must be literals so
 * the scanner can find them, and a new kind fails to compile until it has
 * copy.
 */
function EmailTitle({ kind }: { kind: ParticipantEmailKind }) {
  switch (kind) {
    case "poll_invite":
      return <Trans i18nKey="selfManagedPollInvite" defaults="Poll invite" />;
    case "response_confirmation":
      return (
        <Trans
          i18nKey="selfManagedResponseConfirmation"
          defaults="Response confirmation"
        />
      );
    case "response_edit_links":
      return <Trans i18nKey="selfManagedEditLink" defaults="Edit link" />;
    case "event_invite":
      return <Trans i18nKey="selfManagedEventInvite" defaults="Event invite" />;
    case "event_cancellation":
      return (
        <Trans
          i18nKey="selfManagedEventCancellation"
          defaults="Event cancellation"
        />
      );
    case "event_rsvp_confirmation":
      return (
        <Trans
          i18nKey="selfManagedRsvpConfirmation"
          defaults="Registration confirmation"
        />
      );
  }
}

/** What a participant misses when the space does not send this email. */
function EmailConsequence({ kind }: { kind: ParticipantEmailKind }) {
  switch (kind) {
    case "poll_invite":
      return (
        <Trans
          i18nKey="selfManagedPollInviteConsequence"
          defaults="Without it, people you invite by email never receive their link to the poll."
        />
      );
    case "response_confirmation":
      return (
        <Trans
          i18nKey="selfManagedResponseConfirmationConsequence"
          defaults="Without it, participants have no record of their response and no link to change it."
        />
      );
    case "response_edit_links":
      return (
        <Trans
          i18nKey="selfManagedEditLinkConsequence"
          defaults="Without it, participants who ask for their edit link are told to check their email, but nothing arrives."
        />
      );
    case "event_invite":
      return (
        <Trans
          i18nKey="selfManagedEventInviteConsequence"
          defaults="Without it, participants don't find out which time was chosen or get a calendar invite."
        />
      );
    case "event_cancellation":
      return (
        <Trans
          i18nKey="selfManagedEventCancellationConsequence"
          defaults="Without it, participants still expect the event to happen. The webhook event is only sent when you reopen a scheduled poll. If you cancel the event another way, no webhook event is sent, so contact participants yourself."
        />
      );
    case "event_rsvp_confirmation":
      return (
        <Trans
          i18nKey="selfManagedRsvpConfirmationConsequence"
          defaults="No webhook event is sent, so people who register for an event get no confirmation."
        />
      );
  }
}

export function SelfManagedEmailsList() {
  const emails = SELF_MANAGED_PARTICIPANT_EMAILS.filter(
    // People can only register where public event pages exist.
    ({ kind }) =>
      kind !== "event_rsvp_confirmation" || isFeatureEnabled("events"),
  );

  return (
    <ul className="divide-y divide-card-border">
      {emails.map(({ kind, event }) => (
        <li key={kind} className="space-y-1 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="font-medium text-sm">
              <EmailTitle kind={kind} />
            </span>
            {event ? (
              <code className="font-mono text-muted-foreground text-xs">
                {event}
              </code>
            ) : (
              <Badge size="sm">
                <Trans
                  i18nKey="selfManagedNoWebhookEvent"
                  defaults="No webhook event"
                />
              </Badge>
            )}
          </div>
          <p className="text-pretty text-muted-foreground text-sm">
            <EmailConsequence kind={kind} />
          </p>
        </li>
      ))}
    </ul>
  );
}
