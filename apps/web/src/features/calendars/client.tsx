"use client";

import { useUser } from "@/features/user/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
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
  withEvents = false,
}: {
  start: Date;
  end: Date;
  /** Whether to say what the user is busy with, where Rallly may read it. */
  withEvents?: boolean;
}): {
  busyTimes: BusyTime[];
  problem: BusyTimesProblem | null;
  /** Connecting again would show more of what the user is busy with. */
  needsEventAccess: boolean;
} {
  const { user } = useUser();
  const isCalendarsEnabled = useFeatureFlag("calendars");
  const { data, isError } = trpc.calendars.busyTimes.useQuery(
    { start, end, timeZone: getBrowserTimeZone(), withEvents },
    // Guests have no calendars.
    { enabled: isCalendarsEnabled && !!user && !user.isGuest },
  );
  return {
    busyTimes: data?.busyTimes ?? NO_BUSY_TIMES,
    problem: isError ? "unavailable" : (data?.problem ?? null),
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
