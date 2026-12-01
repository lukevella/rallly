/**
 * Whether Rallly emails the participants and invitees of a space's polls:
 * invites, response confirmations, edit links, booked event invites, RSVP
 * confirmations and cancellations. A space that sends its own (an integrator
 * using the API and webhooks) gets none of them. Emails to the host and
 * members are not participant emails and always go.
 */
export function sendsParticipantEmails(
  space: { selfManagedParticipantEmails: boolean } | null | undefined,
) {
  return !space?.selfManagedParticipantEmails;
}
