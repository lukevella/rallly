"use client";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@rallly/ui/field";
import { Switch } from "@rallly/ui/switch";
import { GlobeIcon } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { SettingIcon } from "@/components/setting-icon";
import { useUser } from "@/features/user/client";
import { Trans } from "@/i18n/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import { isPickingAllDay } from "./poll-options-form/utils";
import type { NewEventData } from "./types";

/**
 * Whether participants start in their own zone or in the zone the times were
 * entered in. A settings row; hidden for date polls and legacy floating polls,
 * which have no zone to show.
 */
export function DisplayTimeZoneSetting({
  floating = false,
}: {
  /** A legacy poll whose times carry no zone. */
  floating?: boolean;
}) {
  const { watch, setValue } = useFormContext<NewEventData>();
  const { user } = useUser();
  const options = watch("options", []);
  const duration = watch("duration");
  const timeZone = watch("timeZone");
  const displayTimeZone = watch("displayTimeZone");

  if (isPickingAllDay({ options, duration }) || (floating && !timeZone)) {
    return null;
  }

  const entryZone = timeZone || user?.timeZone || getBrowserTimeZone();
  const convert = !displayTimeZone;

  return (
    <Field orientation="horizontal">
      <SettingIcon>
        <GlobeIcon />
      </SettingIcon>
      <FieldContent>
        <FieldLabel htmlFor="automatic-time-zone-conversion">
          <Trans
            i18nKey="automaticTimeZoneConversion"
            defaults="Automatic time zone conversion"
          />
        </FieldLabel>
        <FieldDescription>
          <Trans
            i18nKey="automaticTimeZoneConversionDescription"
            defaults="Show times to each participant in their own time zone."
          />
        </FieldDescription>
      </FieldContent>
      <Switch
        id="automatic-time-zone-conversion"
        checked={convert}
        onCheckedChange={(checked) => {
          if (!checked) {
            setValue("timeZone", entryZone);
          }
          setValue("displayTimeZone", checked ? null : entryZone);
        }}
      />
    </Field>
  );
}
