"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import React from "react";
import { setDefaultCalendarAction } from "@/features/calendars/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { toastCalendarAction } from "./toast-calendar-action";

const NONE_VALUE = "none";

export function DefaultCalendarSelect({
  defaultCalendarId,
  accounts,
}: {
  defaultCalendarId: string | null;
  accounts: {
    id: string;
    email: string;
    calendars: { id: string; name: string }[];
  }[];
}) {
  const { t } = useTranslation();
  const setDefaultCalendar = useSafeAction(setDefaultCalendarAction);
  // Goes back to the saved value if the action fails.
  const [value, setValue] = React.useOptimistic(
    defaultCalendarId ?? NONE_VALUE,
  );

  const onValueChange = (nextValue: string) => {
    React.startTransition(async () => {
      setValue(nextValue);
      await toastCalendarAction(
        setDefaultCalendar.executeOrThrow({
          calendarId: nextValue === NONE_VALUE ? null : nextValue,
        }),
        {
          loading: t("settingDefaultCalendar", {
            defaultValue: "Setting default calendar...",
          }),
          success: t("defaultCalendarSetSuccess", {
            defaultValue: "Default calendar set successfully",
          }),
          error: t("defaultCalendarSetError", {
            defaultValue: "Failed to set default calendar",
          }),
        },
      );
    });
  };

  return (
    <Select
      items={{
        [NONE_VALUE]: (
          <Trans
            i18nKey="defaultCalendarNone"
            defaults="No calendar selected"
          />
        ),
        ...Object.fromEntries(
          accounts.flatMap((account) =>
            account.calendars.map((calendar) => [calendar.id, calendar.name]),
          ),
        ),
      }}
      value={value}
      onValueChange={(nextValue) => {
        if (nextValue) {
          onValueChange(nextValue);
        }
      }}
      disabled={setDefaultCalendar.isPending}
    >
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE_VALUE}>
          <Trans
            i18nKey="defaultCalendarNone"
            defaults="No calendar selected"
          />
        </SelectItem>
        {accounts.map((account) => (
          <SelectGroup key={account.id}>
            <SelectLabel>{account.email}</SelectLabel>
            {account.calendars.map((calendar) => (
              <SelectItem key={calendar.id} value={calendar.id}>
                {calendar.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
