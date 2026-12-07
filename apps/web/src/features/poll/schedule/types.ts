/**
 * Who to email when a poll is scheduled. `all` is resolved when the poll is
 * scheduled, so it includes anyone who responded after the caller looked.
 */
export type ScheduleNotify =
  | { mode: "none" }
  | { mode: "all" }
  | { mode: "selected"; participantIds: string[] };
