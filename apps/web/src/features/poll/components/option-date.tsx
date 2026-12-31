"use client";

import { cn } from "@rallly/ui";
import { Trans } from "@/i18n/client";
import { useDateTime, useDateTimeConfig } from "@/lib/datetime/client";
import { formatDateParts } from "@/lib/datetime/format";

type Option = { startTime: Date; duration: number };

// All day dates and floating times are stored as UTC wall time.
export function optionZone(option: Option, floating: boolean) {
  return option.duration === 0 || floating ? { timeZone: "UTC" } : {};
}

/** A small calendar page: the weekday over the day of the month. */
export function OptionDateTile({
  option,
  floating,
  tone = "default",
}: {
  option: Option;
  floating: boolean;
  /** Primary marks a date that is set, muted one that is over. */
  tone?: "default" | "primary" | "muted";
}) {
  const { locale, timeZone } = useDateTimeConfig();
  const { weekday, day } = formatDateParts(option.startTime, {
    locale,
    timeZone: optionZone(option, floating).timeZone ?? timeZone ?? "UTC",
  });
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex size-10 shrink-0 flex-col justify-center gap-1 overflow-hidden rounded-md border border-card-border bg-card text-center",
        tone === "primary" && "border-primary text-primary",
        tone === "muted" && "text-muted-foreground",
      )}
    >
      <div
        className={cn(
          "text-[9px] uppercase leading-none",
          tone !== "primary" && "text-muted-foreground",
        )}
      >
        {weekday}
      </div>
      <div className="font-medium text-sm tabular-nums leading-none">{day}</div>
    </div>
  );
}

/**
 * The option's date beside a calendar tile, with its time range or All day
 * under it.
 */
export function OptionDateHeader({
  option,
  floating,
}: {
  option: Option;
  floating: boolean;
}) {
  const { formatDateTime } = useDateTime();
  const zone = optionZone(option, floating);
  return (
    <div className="flex items-center gap-3">
      <OptionDateTile option={option} floating={floating} />
      <div className="min-w-0">
        <p className="font-medium text-sm">
          {formatDateTime(option.startTime, "weekdayMonthDay", zone)}
        </p>
        {option.duration > 0 ? (
          <p className="text-muted-foreground text-xs tabular-nums">
            {formatDateTime(option.startTime, "time", zone)}
            {" – "}
            {formatDateTime(
              new Date(option.startTime.getTime() + option.duration * 60_000),
              "time",
              zone,
            )}
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">
            <Trans ns="invite" i18nKey="allDay" defaults="All day" />
          </p>
        )}
      </div>
    </div>
  );
}
