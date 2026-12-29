import { Suspense } from "react";
import { AppProviders } from "@/app/components/app-providers";
import { SessionRefresher } from "@/components/session-refresher";
import { TierProvider } from "@/features/billing/client";
import { PayWall } from "@/features/billing/components/pay-wall";
import { loadPayWallPricing } from "@/features/billing/loaders";
import { loadCalendarAccess } from "@/features/calendars/loaders";
import { OpenPollLimitDialog } from "@/features/poll/limit/components/open-poll-limit-dialog";
import { SpaceProvider } from "@/features/space/client";
import { loadActiveSpace } from "@/features/space/loaders";
import { UserProvider } from "@/features/user/client";
import { TimeZoneMismatchDialog } from "@/features/user/components/timezone-mismatch-dialog";
import { getLocale } from "@/i18n/server/get-locale";
import { getSession } from "@/lib/auth";
import { DateTimeProvider } from "@/lib/datetime/client";
import { FeatureFlagsProvider } from "@/lib/feature-flags/client";
import { featureFlagConfig } from "@/lib/feature-flags/config";
import { QueryProvider } from "@/lib/query-provider";
import { TRPCProvider } from "@/trpc/client/provider";

// The session gate awaits below this boundary so the document shell can
// flush before the session store responds; without it, every hard load of
// a space route streams nothing until loadActiveSpace resolves.
async function SpaceGate({ children }: { children: React.ReactNode }) {
  const [locale, session, space, payWallPricing, calendarAccess] =
    await Promise.all([
      getLocale(),
      getSession(),
      loadActiveSpace(),
      loadPayWallPricing(),
      loadCalendarAccess(),
    ]);

  const user = session?.user;

  return (
    <>
      <SessionRefresher />
      <TimeZoneMismatchDialog homeTimeZone={user?.timeZone} />
      <UserProvider user={user ?? null}>
        <DateTimeProvider
          locale={locale}
          timeZone={user?.timeZone}
          timeFormat={user?.timeFormat}
          weekStart={user?.weekStart}
        >
          <TierProvider tier={space.tier}>
            <SpaceProvider space={space}>
              {/* Calendars can be on for this user and not for everyone. */}
              <FeatureFlagsProvider
                value={{ ...featureFlagConfig, ...calendarAccess }}
              >
                {children}
              </FeatureFlagsProvider>
              <PayWall pricing={payWallPricing} />
              <OpenPollLimitDialog />
            </SpaceProvider>
          </TierProvider>
        </DateTimeProvider>
      </UserProvider>
    </>
  );
}

// Only these routes and the optional space ones use tRPC, so React Query loads
// in their layouts and not in the root layout. Server actions use useSafeAction.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppProviders>
      <QueryProvider>
        <TRPCProvider>
          <Suspense>
            <SpaceGate>{children}</SpaceGate>
          </Suspense>
        </TRPCProvider>
      </QueryProvider>
    </AppProviders>
  );
}
