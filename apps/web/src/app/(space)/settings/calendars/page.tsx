import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  PageSection,
  PageSectionContent,
  PageSectionDescription,
  PageSectionDivider,
  PageSectionHeader,
  PageSectionTitle,
} from "@/components/page-layout";
import {
  SettingsPage,
  SettingsPageAction,
  SettingsPageContent,
  SettingsPageDescription,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { Spinner } from "@/components/spinner";
import {
  loadCalendarAccess,
  loadCalendarConnections,
  loadDefaultCalendarId,
} from "@/features/calendars/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { CalendarConnectionFlash } from "./components/calendar-connection-flash";
import { CalendarConnectionList } from "./components/calendar-connection-list";
import { ConnectCalendarDropdown } from "./components/connect-calendar-dropdown";
import { DefaultCalendarSelect } from "./components/default-calendar-select";

export default function CalendarsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CalendarSettings />
    </Suspense>
  );
}

async function CalendarSettings() {
  const access = await loadCalendarAccess();
  if (!access.calendars) {
    notFound();
  }

  return (
    <SettingsPage>
      <CalendarConnectionFlash />
      <SettingsPageHeader>
        <SettingsPageTitle>
          <Trans i18nKey="calendars" defaults="Calendars" />
        </SettingsPageTitle>
        <SettingsPageDescription>
          <Trans
            i18nKey="calendarsDescription"
            defaults="Manage your calendar connections"
          />
        </SettingsPageDescription>
        <SettingsPageAction>
          <ConnectCalendarDropdown />
        </SettingsPageAction>
      </SettingsPageHeader>
      <SettingsPageContent>
        {access.calendarEvents ? (
          <>
            <PageSection variant="card">
              <PageSectionHeader>
                <PageSectionTitle>
                  <Trans
                    i18nKey="defaultCalendar"
                    defaults="Default calendar"
                  />
                </PageSectionTitle>
                <PageSectionDescription>
                  <Trans
                    i18nKey="defaultCalendarDescription"
                    defaults="Select the calendar that we should create events in"
                  />
                </PageSectionDescription>
              </PageSectionHeader>
              <PageSectionContent>
                <Suspense fallback={<Spinner />}>
                  <DefaultCalendar />
                </Suspense>
              </PageSectionContent>
            </PageSection>
            <PageSectionDivider />
          </>
        ) : null}
        <Suspense fallback={<Spinner />}>
          <Connections />
        </Suspense>
      </SettingsPageContent>
    </SettingsPage>
  );
}

async function DefaultCalendar() {
  const [connections, savedCalendarId] = await Promise.all([
    loadCalendarConnections(),
    loadDefaultCalendarId(),
  ]);
  // Events can only be created in calendars the user owns.
  const accounts = connections
    .map(({ id, email, providerCalendars }) => ({
      id,
      email,
      calendars: providerCalendars
        .filter((calendar) => calendar.isOwned)
        .map(({ id, name }) => ({ id, name })),
    }))
    .filter((account) => account.calendars.length > 0);
  const isSavedCalendarOffered = accounts.some((account) =>
    account.calendars.some((calendar) => calendar.id === savedCalendarId),
  );

  return (
    <DefaultCalendarSelect
      defaultCalendarId={isSavedCalendarOffered ? savedCalendarId : null}
      accounts={accounts}
    />
  );
}

async function Connections() {
  return (
    <CalendarConnectionList connections={await loadCalendarConnections()} />
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("calendars", "Calendars"),
    description: t("calendarsDescription", "Manage your calendar connections"),
  };
}
