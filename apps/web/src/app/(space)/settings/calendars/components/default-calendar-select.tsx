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
        (calendar) => calendar.isWritable,
      ),
    }))
    .filter((connection) => connection.providerCalendars.length > 0);

  const setDefaultCalendar = trpc.calendars.setDefault.useMutation();
  const { t } = useTranslation();
  const onValueChange = (value: string) => {
    toast.promise(
      setDefaultCalendar.mutateAsync({
        calendarId: value === NONE_VALUE ? null : value,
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
      defaultValue={defaultCalendar?.defaultDestinationCalendarId ?? NONE_VALUE}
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
