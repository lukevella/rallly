import { GOOGLE_CALENDAR_SCOPES } from "./constants";

// Google lets the user leave single permissions unticked and still completes
// the sign in, and a credential shared with Google Meet can be replaced by a
// grant without the calendar permissions.
export function canReadGoogleCalendars(grantedScopes: string[]) {
  return GOOGLE_CALENDAR_SCOPES.every((scope) => grantedScopes.includes(scope));
}

export function needsReconnect({
  provider,
  credential,
}: {
  provider: string;
  credential: { scopes: string[] };
}) {
  return provider === "google" && !canReadGoogleCalendars(credential.scopes);
}
