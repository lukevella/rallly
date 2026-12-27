/**
 * A create or a removal claimed longer ago than this was cut off: the server
 * stopped before it recorded an outcome. Well past the time all its requests
 * can take.
 */
export const CALENDAR_ENTRY_CLAIM_TIMEOUT_MS = 2 * 60_000;

/**
 * The longest a booking waits for one request, a token refresh and its
 * repeats included.
 */
export const CALENDAR_REQUEST_TIMEOUT_MS = 10_000;

/**
 * How long to wait before each next try at removing an event, about two days
 * in all. After the last one the host is asked to remove it.
 */
export const CALENDAR_ENTRY_REMOVAL_DELAYS_MS = [
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  6 * 60 * 60_000,
  12 * 60 * 60_000,
  24 * 60 * 60_000,
];

/** Entries one scheduled run takes. The rest wait for the next run. */
export const CALENDAR_ENTRY_BATCH_SIZE = 50;

export const CALENDAR_ENTRY_CONCURRENCY = 5;
