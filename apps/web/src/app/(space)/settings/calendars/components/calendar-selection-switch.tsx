"use client";

import { Switch } from "@rallly/ui/switch";
import React from "react";
import { setCalendarSelectionAction } from "@/features/calendars/actions";
import { useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { toastCalendarAction } from "./toast-calendar-action";

export function CalendarSelectionSwitch({
  calendarId,
  name,
  isSelected,
}: {
  calendarId: string;
  name: string;
  isSelected: boolean;
}) {
  const { t } = useTranslation();
  const setCalendarSelection = useSafeAction(setCalendarSelectionAction);
  // Goes back to the saved value if the action fails.
  const [checked, setChecked] = React.useOptimistic(isSelected);

  return (
    <Switch
      aria-label={name}
      checked={checked}
      disabled={setCalendarSelection.isPending}
      onCheckedChange={(nextChecked) => {
        React.startTransition(async () => {
          setChecked(nextChecked);
          await toastCalendarAction(
            setCalendarSelection.executeOrThrow({
              calendarId,
              isSelected: nextChecked,
            }),
            {
              loading: t("settingCalendarSelection", {
                defaultValue: "Setting calendar selection...",
              }),
              success: t("calendarSelectionSetSuccess", {
                defaultValue: "Calendar selection set successfully",
              }),
              error: t("calendarSelectionSetError", {
                defaultValue: "Failed to set calendar selection",
              }),
            },
          );
        });
      }}
    />
  );
}
