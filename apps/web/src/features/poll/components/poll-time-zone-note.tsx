"use client";

import { cn } from "@rallly/ui";
import { GlobeIcon } from "lucide-react";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { usePollTimeZone } from "@/features/poll/client";
import { TimeZonePicker } from "@/features/poll/invite/components/time-zone-picker";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * Which zone a time poll's times are in, beside them: the zone with a picker
 * to change it, or a note that floating times aren't converted. Callers
 * render it for time polls only. A span, so it can sit in a description.
 */
export function PollTimeZoneNote({
  className,
  onChange,
}: {
  className?: string;
  onChange?: (timeZone: string) => void;
}) {
  const { t } = useTranslation("invite");
  const { timeZone, floating } = usePollTimeZone();
  const noteClassName = cn(
    "flex items-center gap-1.5 text-muted-foreground text-sm",
    className,
  );

  if (floating) {
    return (
      <span className={noteClassName}>
        <GlobeIcon aria-hidden="true" className="size-4 shrink-0" />
        <Trans
          ns="invite"
          i18nKey="pollTimesNotConverted"
          defaults="Times aren't converted to your time zone"
        />
      </span>
    );
  }

  if (!timeZone) {
    return null;
  }

  const city = getCityFromTimezoneId(timeZone);

  return (
    <span className={noteClassName}>
      <GlobeIcon aria-hidden="true" className="size-4 shrink-0" />
      <Trans
        ns="invite"
        i18nKey="screenReaderTimesShownIn"
        defaults="<prefix>Times shown in</prefix> <picker>{city} time</picker>"
        values={{ city }}
        components={{
          prefix: <span className="max-sm:sr-only" />,
          picker: (
            <TimeZonePicker
              className="text-foreground"
              triggerLabel={t("screenReaderChangeTimeZone", {
                defaultValue: "{city} time. Change time zone",
                city,
              })}
              onChange={onChange}
            />
          ),
        }}
      />
    </span>
  );
}
