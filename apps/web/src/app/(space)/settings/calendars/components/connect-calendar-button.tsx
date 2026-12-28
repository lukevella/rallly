"use client";

import { Button } from "@rallly/ui/button";
import { PlusIcon } from "lucide-react";
import { connectToCalendar } from "@/features/calendars/client";
import { Trans } from "@/i18n/client";

/** Goes straight to Google, the only calendar on offer. */
export function ConnectCalendarButton() {
  return (
    <Button onClick={() => connectToCalendar("google-calendar")}>
      <PlusIcon data-icon="inline-start" />
      <Trans i18nKey="connectCalendar" defaults="Connect calendar" />
    </Button>
  );
}
