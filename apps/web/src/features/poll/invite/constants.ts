import { isBillingEnabled } from "@/features/billing/constants";

// Per user, across all their polls, rolling 24h. Per poll caps don't stop
// multi poll spam; this one does. Pro has no monthly limit, so this is the
// only cap a Pro sender meets and is advertised beside "unlimited".
export const MAX_EMAIL_INVITES_PER_DAY = 100;

// Per free space, per UTC calendar month, pooled across its members. Enough
// to try invites on a poll or two; Pro is unlimited.
export const FREE_EMAIL_INVITES_PER_MONTH = 10;

// Usage is always counted; refusing at the limit is switched on separately,
// and only where billing exists because upgrading is the way out. Until it
// is on, free spaces have no allowance and email invites stay Pro only.
export const isEmailInviteQuotaEnabled =
  isBillingEnabled && process.env.EMAIL_INVITE_QUOTA_ENABLED === "true";
