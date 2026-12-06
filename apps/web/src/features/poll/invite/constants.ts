// Per user, across all their polls, rolling 24h. Per poll caps don't stop
// multi poll spam; this one does. Pro has no allowance to spend, so this is the
// only cap a Pro sender meets and is advertised beside "unlimited".
export const MAX_EMAIL_INVITES_PER_DAY = 100;

// Per owner, in total, shared by all their free spaces and those spaces'
// members. A one time taste of the feature; Pro is unlimited.
export const FREE_EMAIL_INVITES = 10;

// Only invites sent from this month on count against the free allowance.
// Moving it forward gives every free user a full allowance again. Usage is
// stored by UTC month, so it must be the first of one.
export const FREE_EMAIL_INVITES_SINCE = new Date("2026-12-01T00:00:00Z");
