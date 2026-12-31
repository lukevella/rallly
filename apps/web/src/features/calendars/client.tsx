"use client";

import { useUser } from "@/features/user/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { trpc } from "@/trpc/client";
import type { BusyTime, BusyTimesProblem } from "./types";

const NO_BUSY_TIMES: BusyTime[] = [];

function useCanHaveCalendars() {
  const { user } = useUser();
  const isCalendarsEnabled = useFeatureFlag("calendars");
  // Guests have no calendars.
  return isCalendarsEnabled && !!user && !user.isGuest;
}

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
  const enabled = useCanHaveCalendars();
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

/**
 * When the user is busy in any of the periods, from one request for each. See
 * `useBusyTimes`.
 */
export function useBusyTimesInPeriods({
  periods,
  timeZone,
}: {
  periods: { start: Date; end: Date }[];
  timeZone: string;
}): { busyTimes: BusyTime[]; problem: BusyTimesProblem | null } {
  const enabled = useCanHaveCalendars();
  const results = trpc.useQueries((t) =>
    periods.map(({ start, end }) =>
      t.calendars.busyTimes({ start, end, timeZone }, { enabled }),
    ),
  );
  const problems = results.map(({ data, isError }) =>
    isError ? "unavailable" : (data?.problem ?? null),
  );
  return {
    busyTimes: results.flatMap(({ data }) => data?.busyTimes ?? []),
    // The one the user can act on comes first.
    problem: problems.includes("access_revoked")
      ? "access_revoked"
      : problems.includes("unavailable")
        ? "unavailable"
        : null,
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
