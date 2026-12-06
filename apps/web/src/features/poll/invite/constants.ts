// Per user, across all their polls, rolling 24h. Per poll caps don't stop
// multi poll spam; this one does. Pro has no monthly limit, so this is the
// only cap a Pro sender meets and is advertised beside "unlimited".
export const MAX_EMAIL_INVITES_PER_DAY = 100;

// Per owner, per UTC calendar month, shared by all their free spaces and
// those spaces' members. Enough to try invites on a poll or two; Pro is
// unlimited.
export const FREE_EMAIL_INVITES_PER_MONTH = 10;
