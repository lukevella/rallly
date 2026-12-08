// Per user, across all their polls, rolling 24h. Per poll caps don't stop
// multi poll spam; this one does. Pro has no allowance to spend, so this is the
// only cap a Pro sender meets and is advertised beside "unlimited".
export const MAX_EMAIL_INVITES_PER_DAY = 100;

// People one send from the app can invite. Sent within the request, so this
// also bounds how long the host waits.
export const MAX_EMAIL_INVITES_PER_BATCH = 100;

// As long as an address can be.
export const INVITEE_QUERY_MAX_LENGTH = 254;

// Enough that some are left to suggest once a full batch has been picked.
export const INVITE_SUGGESTION_LIMIT = MAX_EMAIL_INVITES_PER_BATCH + 50;

// Invites of a batch sent at once. The SES send rate is shared with every
// other email, login codes included, so a batch must not take all of it.
export const EMAIL_INVITE_BATCH_CONCURRENCY = 5;

export const INVITEE_NAME_MAX_LENGTH = 100;

// Per owner, in total, shared by all their free spaces and those spaces'
// members. A one time taste of the feature; Pro is unlimited.
export const FREE_EMAIL_INVITES = 10;

// Only invites sent from this month on count against the free allowance.
// Moving it forward gives every free user a full allowance again. Usage is
// stored by UTC month, so it must be the first of one.
export const FREE_EMAIL_INVITES_SINCE = new Date("2026-12-01T00:00:00Z");
