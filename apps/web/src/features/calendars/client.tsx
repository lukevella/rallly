"use client";

import { useUser } from "@/features/user/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { trpc } from "@/trpc/client";
import type { BusyTime, BusyTimesProblem } from "./types";

const NO_BUSY_TIMES: BusyTime[] = [];

/**
 * When the user is busy, or nothing until that is known. With a `problem`, the
 * times are incomplete and the user must be told.
 */
export function useBusyTimes({
  start,
  end,
  timeZone,
  withEvents = false,
}: {
  start: Date;
  end: Date;
  /**
   * The user's, for all-day events that come without one. The same zone the
   * period is made with, or the day before or after can seem to conflict.
   */
  timeZone: string;
  /** Whether to say what the user is busy with, where Rallly may read it. */
  withEvents?: boolean;
}): {
  busyTimes: BusyTime[];
  problem: BusyTimesProblem | null;
  /** The first answer has not arrived, so the user may be busy. */
  isChecking: boolean;
  /** Connecting again would show more of what the user is busy with. */
  needsEventAccess: boolean;
} {
  const { user } = useUser();
  const isCalendarsEnabled = useFeatureFlag("calendars");
  // Guests have no calendars.
  const enabled = isCalendarsEnabled && !!user && !user.isGuest;
  const { data, isError, isPending } = trpc.calendars.busyTimes.useQuery(
    { start, end, timeZone, withEvents },
    { enabled },
  );
  return {
    busyTimes: data?.busyTimes ?? NO_BUSY_TIMES,
    problem: isError ? "unavailable" : (data?.problem ?? null),
    isChecking: enabled && isPending,
    needsEventAccess: data?.needsEventAccess ?? false,
  };
}

interface ConnectOptions {
  /**
   * URL to redirect to after successful connection
   */
  redirectTo?: string;
}

/**
 * Initiate calendar connection OAuth flow
 * @param integrationId - Calendar integration ID to connect
 * @param options - Connection options
 */
export const connectToCalendar = (
  integrationId: string,
  options: ConnectOptions = {},
) => {
  const redirectTo = options.redirectTo || window.location.pathname;

  const url = new URL(
    `/api/integrations/auth/${integrationId}`,
    window.location.origin,
  );

  url.searchParams.set("redirect", redirectTo);

  window.location.href = url.toString();
};
