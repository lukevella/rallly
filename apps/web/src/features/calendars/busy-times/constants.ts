/**
 * The longest period one request may ask for. The month view needs a month,
 * which lasts an hour more than 31 days when clocks go back in it.
 */
export const BUSY_TIMES_MAX_DAYS = 32;
