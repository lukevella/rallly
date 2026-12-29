"use client";

import { useUser } from "@/features/user/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { trpc } from "@/trpc/client";
import type { BusyTime } from "./types";

const NO_BUSY_TIMES: BusyTime[] = [];

/** When the user is busy, or nothing until that is known. */
export function useBusyTimes({ start, end }: { start: Date; end: Date }) {
  const { user } = useUser();
  const isCalendarsEnabled = useFeatureFlag("calendars");
  const { data = NO_BUSY_TIMES } = trpc.calendars.busyTimes.useQuery(
    { start, end },
    // Guests have no calendars.
    { enabled: isCalendarsEnabled && !!user && !user.isGuest },
  );
  return data;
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
