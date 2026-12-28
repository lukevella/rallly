import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  PageSection,
  PageSectionContent,
  PageSectionDescription,
  PageSectionHeader,
  PageSectionTitle,
} from "@/components/page-layout";
import {
  SettingsPage,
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
import { CalendarProviderList } from "./components/calendar-provider-list";
import { ConflictCalendars } from "./components/conflict-calendars";
import { ConnectCalendarButton } from "./components/connect-calendar-button";
import { DefaultCalendarSelect } from "./components/default-calendar-select";

// The text on one side and its control on the other, stacked on a phone.
const rowHeaderClassName =
  "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between";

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
      </SettingsPageHeader>
      <SettingsPageContent>
        <Suspense fallback={<Spinner />}>
          <CalendarSections />
        </Suspense>
      </SettingsPageContent>
    </SettingsPage>
  );
}

async function CalendarSections() {
  const [access, connections] = await Promise.all([
    loadCalendarAccess(),
    loadCalendarConnections(),
  ]);

  if (connections.length === 0) {
    return (
      <PageSection variant="card">
        <PageSectionHeader>
          <PageSectionTitle>
            <Trans
              i18nKey="connectYourCalendar"
              defaults="Connect your calendar"
            />
          </PageSectionTitle>
          <PageSectionDescription>
            {access.calendarEvents ? (
              <Trans
                i18nKey="connectYourCalendarEventsDescription"
                defaults="Add the polls you finalize to your calendar and check it for conflicts"
              />
            ) : (
              <Trans
                i18nKey="connectYourCalendarDescription"
                defaults="Check your calendar for conflicts"
              />
            )}
          </PageSectionDescription>
        </PageSectionHeader>
        <PageSectionContent>
          <CalendarProviderList />
        </PageSectionContent>
      </PageSection>
    );
  }

  return (
    <>
      <PageSection variant="card">
        <PageSectionHeader className={rowHeaderClassName}>
          <PageSectionTitle>
            <Trans i18nKey="connectedAccounts" defaults="Connected accounts" />
          </PageSectionTitle>
          <ConnectCalendarButton />
        </PageSectionHeader>
        <PageSectionContent>
          <CalendarConnectionList
            connections={connections.map(
              ({ providerCalendars: _, ...connection }) => connection,
            )}
          />
        </PageSectionContent>
      </PageSection>
      {access.calendarEvents ? (
        <PageSection variant="card">
          <PageSectionHeader className={rowHeaderClassName}>
            <div className="min-w-0">
              <PageSectionTitle>
                <Trans i18nKey="defaultCalendar" defaults="Default calendar" />
              </PageSectionTitle>
              <PageSectionDescription>
                <Trans
                  i18nKey="defaultCalendarDescription"
                  defaults="Select the calendar that we should create events in"
                />
              </PageSectionDescription>
            </div>
            <DefaultCalendar />
          </PageSectionHeader>
        </PageSection>
      ) : null}
      <ConflictCalendars
        accounts={connections
          .map(({ id, email, providerCalendars }) => ({
            id,
            email,
            calendars: providerCalendars.map(
              ({ id, name, color, isSelected }) => ({
                id,
                name,
                color,
                isSelected,
              }),
            ),
          }))
          .filter((account) => account.calendars.length > 0)}
      />
    </>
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
        .map(({ id, name, color }) => ({ id, name, color })),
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

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("calendars", "Calendars"),
    description: t("calendarsDescription", "Manage your calendar connections"),
  };
}
