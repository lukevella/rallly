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
import { Trans, useTranslation } from "@/i18n/client";
import { trpc } from "@/trpc/client";

const NONE_VALUE = "none";

export function DefaultCalendarSelect() {
  const { data: defaultCalendar } = trpc.calendars.getDefault.useQuery();
  const { data: allConnections } = trpc.calendars.list.useQuery();
  // Events can only be created in calendars the user owns.
  const connections = allConnections
    ?.map((connection) => ({
      ...connection,
      providerCalendars: connection.providerCalendars.filter(
        (calendar) => calendar.isOwned,
      ),
    }))
    .filter((connection) => connection.providerCalendars.length > 0);

  const utils = trpc.useUtils();
  const setDefaultCalendar = trpc.calendars.setDefault.useMutation({
    onSettled: () => utils.calendars.getDefault.invalidate(),
  });
  const { t } = useTranslation();
  const onValueChange = (value: string) => {
    toast.promise(
      setDefaultCalendar
        .mutateAsync({ calendarId: value === NONE_VALUE ? null : value })
        .then((result) => {
          if (!result.success) {
            throw new Error("Default calendar was refused");
          }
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
  };

  const savedCalendarId = defaultCalendar?.defaultDestinationCalendarId;
  const isSavedCalendarOffered = connections?.some((connection) =>
    connection.providerCalendars.some(
      (calendar) => calendar.id === savedCalendarId,
    ),
  );

  const savedValue =
    savedCalendarId && isSavedCalendarOffered ? savedCalendarId : NONE_VALUE;
  const value = setDefaultCalendar.isPending
    ? (setDefaultCalendar.variables.calendarId ?? NONE_VALUE)
    : savedValue;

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
          (connections ?? []).flatMap((connection) =>
            connection.providerCalendars.map((calendar) => [
              calendar.id,
              calendar.name,
            ]),
          ),
        ),
      }}
      value={value}
      onValueChange={(value) => {
        if (value) {
          onValueChange(value);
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
        {connections?.map((connection) => (
          <SelectGroup key={connection.id}>
            <SelectLabel>{connection.email}</SelectLabel>
            {connection.providerCalendars.map((calendar) => (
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
