"use client";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@rallly/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { GlobeIcon } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { SettingIcon } from "@/components/setting-icon";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { useUser } from "@/features/user/client";
import { Trans } from "@/i18n/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import { isAllDay } from "./poll-options-form/utils";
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
  const timeZone = watch("timeZone");
  const displayTimeZone = watch("displayTimeZone");

  if (isAllDay(options) || (floating && !timeZone)) {
    return null;
  }

  const entryZone = timeZone || user?.timeZone || getBrowserTimeZone();
  const cityTime = (
    <Trans
      i18nKey="cityTime"
      defaults="{city} time"
      values={{ city: getCityFromTimezoneId(entryZone) }}
    />
  );
  const ownTimeZone = (
    <Trans
      i18nKey="pollOptionsFormTheirOwnTimeZone"
      defaults="Their own time zone"
    />
  );

  return (
    <Field orientation="responsive" className="@md/field-group:gap-2 gap-4">
      <SettingIcon>
        <GlobeIcon />
      </SettingIcon>
      <FieldContent>
        <FieldLabel htmlFor="display-time-zone">
          <Trans
            i18nKey="pollOptionsFormShowTimesIn"
            defaults="Show participants times in"
          />
        </FieldLabel>
        <FieldDescription>
          <Trans
            i18nKey="displayTimeZoneSettingDescription"
            defaults="Participants can still switch to another time zone."
          />
        </FieldDescription>
      </FieldContent>
      {/* The wrapper takes the responsive orientation's `*:w-full` so the
        select sizes to its content when stacked. */}
      <div>
        <Select
          items={{ viewer: ownTimeZone, pinned: cityTime }}
          value={displayTimeZone ? "pinned" : "viewer"}
          onValueChange={(value) => {
            if (!value) {
              return;
            }
            const pinned = value === "pinned";
            if (pinned) {
              setValue("timeZone", entryZone);
            }
            setValue("displayTimeZone", pinned ? entryZone : null);
          }}
        >
          <SelectTrigger id="display-time-zone">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="viewer">{ownTimeZone}</SelectItem>
            <SelectItem value="pinned">{cityTime}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Field>
  );
}
