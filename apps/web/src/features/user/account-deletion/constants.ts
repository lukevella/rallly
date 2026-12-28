export const ACCOUNT_DELETION_GRACE_DAYS = 7;

// The email says how long the code is valid, so change both together.
export const ACCOUNT_DELETION_CODE_TTL_MS = 15 * 60 * 1000;

/** Wrong codes accepted before the user has to request a new one. */
export const ACCOUNT_DELETION_CODE_MAX_ATTEMPTS = 3;
