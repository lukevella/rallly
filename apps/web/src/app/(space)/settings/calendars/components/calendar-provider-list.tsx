"use client";

import { Button } from "@rallly/ui/button";
import type React from "react";
import { StackedList, StackedListItem } from "@/components/stacked-list";
import { connectToCalendar } from "@/features/calendars/client";
import { CalendarProviderIcon } from "@/features/calendars/components/calendar-provider-icon";
import type { CalendarProviderId } from "@/features/calendars/types";
import { Trans } from "@/i18n/client";

/** Every calendar the user can connect, for when there is none yet. */
export function CalendarProviderList({
  providers,
}: {
  providers: CalendarProviderId[];
}) {
  return (
    <StackedList variant="plain">
      {providers.includes("google") ? (
        <CalendarProviderItem
          provider="google"
          integrationId="google-calendar"
          name={
            <Trans i18nKey="connectGoogleCalendar" defaults="Google Calendar" />
          }
        />
      ) : null}
      {providers.includes("outlook") ? (
        <CalendarProviderItem
          provider="microsoft"
          integrationId="outlook-calendar"
          name={
            <Trans
              i18nKey="connectOutlookCalendar"
              defaults="Outlook Calendar"
            />
          }
        />
      ) : null}
    </StackedList>
  );
}

function CalendarProviderItem({
  provider,
  integrationId,
  name,
}: {
  provider: string;
  integrationId: string;
  name: React.ReactNode;
}) {
  const nameId = `${integrationId}-name`;
  const buttonId = `${integrationId}-connect`;
  return (
    <StackedListItem className="gap-x-4">
      <span className="shrink-0">
        <CalendarProviderIcon provider={provider} size={32} />
      </span>
      <p id={nameId} className="min-w-0 flex-1 font-semibold text-sm">
        {name}
      </p>
      <Button
        id={buttonId}
        aria-labelledby={`${buttonId} ${nameId}`}
        onClick={() => connectToCalendar(integrationId)}
      >
        <Trans i18nKey="connect" defaults="Connect" />
      </Button>
    </StackedListItem>
  );
}
