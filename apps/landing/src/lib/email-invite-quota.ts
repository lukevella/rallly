// The same switch the app enforces the allowance with, so the copy only
// offers free email invites once free spaces can send them. Read at build
// time: the pages that use it are prerendered, so a change needs a redeploy.
export const isEmailInviteQuotaEnabled =
  process.env.EMAIL_INVITE_QUOTA_ENABLED === "true";

// Mirrors FREE_EMAIL_INVITES_PER_MONTH in apps/web/src/features/poll/invite/constants.ts
export const FREE_EMAIL_INVITES_PER_MONTH = 10;
