"use client";

import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { PlusIcon } from "lucide-react";
import { connectToCalendar } from "@/features/calendars/client";
import { CalendarProviderIcon } from "@/features/calendars/components/calendar-provider-icon";
import { Trans } from "@/i18n/client";

/** Goes straight to Google where that is the only calendar on offer. */
export function ConnectCalendarButton({
  offersOutlook,
}: {
  offersOutlook: boolean;
}) {
  const label = (
    <>
      <PlusIcon data-icon="inline-start" />
      <Trans i18nKey="connectCalendar" defaults="Connect calendar" />
    </>
  );

  if (!offersOutlook) {
    return (
      <Button onClick={() => connectToCalendar("google-calendar")}>
        {label}
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button />}>{label}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => connectToCalendar("google-calendar")}>
          <CalendarProviderIcon provider="google" size={16} />
          <Trans i18nKey="connectGoogleCalendar" defaults="Google Calendar" />
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => connectToCalendar("outlook-calendar")}>
          <CalendarProviderIcon provider="microsoft" size={16} />
          <Trans i18nKey="connectOutlookCalendar" defaults="Outlook Calendar" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
