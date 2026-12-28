"use client";

import { Button } from "@rallly/ui/button";
import { StackedList, StackedListItem } from "@/components/stacked-list";
import { connectToCalendar } from "@/features/calendars/client";
import { CalendarProviderIcon } from "@/features/calendars/components/calendar-provider-icon";
import { Trans } from "@/i18n/client";

/** Every calendar the user can connect, for when there is none yet. */
export function CalendarProviderList() {
  return (
    <StackedList variant="plain">
      <StackedListItem className="gap-x-4">
        <span className="shrink-0">
          <CalendarProviderIcon provider="google" size={32} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-sm">
            <Trans i18nKey="connectGoogleCalendar" defaults="Google Calendar" />
          </p>
          <p className="text-pretty text-muted-foreground text-sm">
            <Trans
              i18nKey="googleCalendarAccounts"
              defaults="Gmail and Google Workspace accounts"
            />
          </p>
        </div>
        <Button onClick={() => connectToCalendar("google-calendar")}>
          <Trans i18nKey="connect" defaults="Connect" />
        </Button>
      </StackedListItem>
    </StackedList>
  );
}
