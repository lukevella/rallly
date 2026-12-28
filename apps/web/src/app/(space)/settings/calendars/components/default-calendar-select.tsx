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
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { setDefaultCalendarAction } from "@/features/calendars/actions";
import { CalendarColorDot } from "@/features/calendars/components/calendar-color-dot";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

const NONE_VALUE = "none";

export function DefaultCalendarSelect({
  defaultCalendarId,
  accounts,
}: {
  defaultCalendarId: string | null;
  accounts: {
    id: string;
    email: string;
    calendars: { id: string; name: string; color: string | null }[];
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
      const saving = setDefaultCalendar.executeOrThrow({
        calendarId: nextValue === NONE_VALUE ? null : nextValue,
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
            account.calendars.map((calendar) => [
              calendar.id,
              <CalendarLabel key={calendar.id} calendar={calendar} />,
            ]),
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
      <SelectTrigger
        aria-label={t("defaultCalendar", { defaultValue: "Default calendar" })}
        className="w-full sm:w-auto sm:min-w-48 sm:max-w-64"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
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
                <CalendarLabel calendar={calendar} />
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function CalendarLabel({
  calendar,
}: {
  calendar: { name: string; color: string | null };
}) {
  return (
    <span className="flex min-w-0 items-center gap-x-2.5">
      <CalendarColorDot color={calendar.color} />
      <span className="truncate">{calendar.name}</span>
    </span>
  );
}
