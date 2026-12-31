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
import {
  getOwnedCalendarAccounts,
  hasCalendar,
} from "@/features/calendars/utils";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { CalendarConnectionFlash } from "./components/calendar-connection-flash";
import { CalendarConnectionList } from "./components/calendar-connection-list";
import { CalendarListSync } from "./components/calendar-list-sync";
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
        <Suspense fallback={null}>
          <ConnectCalendarAction />
        </Suspense>
      </SettingsPageHeader>
      <SettingsPageContent>
        <Suspense fallback={<Spinner />}>
          <CalendarSections />
        </Suspense>
      </SettingsPageContent>
    </SettingsPage>
  );
}

async function ConnectCalendarAction() {
  const [access, connections] = await Promise.all([
    loadCalendarAccess(),
    loadCalendarConnections(),
  ]);

  // With no connections, the page content already lists the providers.
  if (connections.length === 0) {
    return null;
  }

  return (
    <SettingsPageAction>
      <ConnectCalendarButton offersOutlook={access.outlookCalendar} />
    </SettingsPageAction>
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
        <PageSectionContent>
          <CalendarProviderList offersOutlook={access.outlookCalendar} />
        </PageSectionContent>
      </PageSection>
    );
  }

  return (
    <>
      <CalendarListSync />
      <PageSection variant="card">
        <PageSectionHeader>
          <PageSectionTitle>
            <Trans i18nKey="connectedAccounts" defaults="Connected accounts" />
          </PageSectionTitle>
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
  const accounts = getOwnedCalendarAccounts(connections);

  return (
    <DefaultCalendarSelect
      defaultCalendarId={
        hasCalendar(accounts, savedCalendarId) ? savedCalendarId : null
      }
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
