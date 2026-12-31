"use client";

import React from "react";
import { syncStaleCalendarsAction } from "@/features/calendars/actions";

/**
 * Brings the calendar lists up to date once the page shows the stored ones.
 * The user didn't ask for it, so a failure is silent.
 */
export function CalendarListSync() {
  React.useEffect(() => {
    syncStaleCalendarsAction().catch(() => {});
  }, []);

  return null;
}
