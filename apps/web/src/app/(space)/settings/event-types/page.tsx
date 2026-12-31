import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  SettingsPage,
  SettingsPageAction,
  SettingsPageContent,
  SettingsPageDescription,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { Spinner } from "@/components/spinner";
import { CreateEventTypeButton } from "@/features/event-types/components/create-event-type-button";
import {
  EventTypesEmptyState,
  EventTypesList,
} from "@/features/event-types/components/event-types-list";
import { loadEventTypes } from "@/features/event-types/loaders";
import { loadSpaceMembers } from "@/features/space/member/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

export default function EventTypesPage() {
  if (!isFeatureEnabled("eventTypes")) {
    notFound();
  }

  return (
    <SettingsPage>
      <SettingsPageHeader>
        <SettingsPageTitle>
          <Trans i18nKey="eventTypes" defaults="Event Types" />
        </SettingsPageTitle>
        <SettingsPageDescription>
          <Trans
            i18nKey="eventTypesDescription"
            defaults="Reusable event configurations."
          />
        </SettingsPageDescription>
        <SettingsPageAction>
          <CreateEventTypeButton />
        </SettingsPageAction>
      </SettingsPageHeader>
      <SettingsPageContent>
        <Suspense fallback={<Spinner />}>
          <EventTypes />
        </Suspense>
      </SettingsPageContent>
    </SettingsPage>
  );
}

async function EventTypes() {
  const [eventTypes, members] = await Promise.all([
    loadEventTypes(),
    loadSpaceMembers(),
  ]);

  if (eventTypes.length === 0) {
    return <EventTypesEmptyState />;
  }

  return (
    <EventTypesList
      eventTypes={eventTypes}
      members={members.map(({ userId, name, image, isOwner }) => ({
        userId,
        name,
        image,
        isOwner,
      }))}
    />
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("eventTypes", {
      defaultValue: "Event Types",
    }),
  };
}
