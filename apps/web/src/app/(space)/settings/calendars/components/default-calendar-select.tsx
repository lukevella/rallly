"use client";

import { toast } from "@rallly/ui/sonner";
import React from "react";
import { setDefaultCalendarAction } from "@/features/calendars/actions";
import { CalendarSelect } from "@/features/calendars/components/calendar-select";
import type { CalendarAccount } from "@/features/calendars/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function DefaultCalendarSelect({
  defaultCalendarId,
  accounts,
}: {
  defaultCalendarId: string | null;
  accounts: CalendarAccount[];
}) {
  const { t } = useTranslation();
  const setDefaultCalendar = useSafeAction(setDefaultCalendarAction);
  // Goes back to the saved value if the action fails.
  const [value, setValue] = React.useOptimistic(defaultCalendarId);

  const onValueChange = (nextValue: string | null) => {
    React.startTransition(async () => {
      setValue(nextValue);
      const saving = setDefaultCalendar.executeOrThrow({
        calendarId: nextValue,
      });
      toast.promise(saving, {
        loading: t("settingDefaultCalendar", {
          defaultValue: "Setting default calendar...",
        }),
        success: t("defaultCalendarSetSuccess", {
          defaultValue: "Default calendar set successfully",
        }),
      });
      try {
        await saving;
      } catch {
        // useSafeAction reports the error
      }
    });
  };

  return (
    <CalendarSelect
      align="end"
      className="w-full sm:w-auto sm:min-w-48 sm:max-w-64"
      aria-label={t("defaultCalendar", { defaultValue: "Default calendar" })}
      accounts={accounts}
      value={value}
      onValueChange={onValueChange}
      noneLabel={
        <Trans i18nKey="defaultCalendarNone" defaults="No calendar selected" />
      }
      disabled={setDefaultCalendar.isPending}
    />
  );
}
