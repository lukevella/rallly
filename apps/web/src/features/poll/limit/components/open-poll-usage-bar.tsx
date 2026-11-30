"use client";

import { cn } from "@rallly/ui";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { Trans, useTranslation } from "@/i18n/client";

export function OpenPollUsageBar({
  openCount,
  limit,
  label = <Trans i18nKey="openPolls" defaults="Open polls" />,
}: {
  openCount: number;
  limit: number;
  /** Replaces the default label, e.g. with a popover title */
  label?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const isAtLimit = openCount >= limit;
  const usageText = t("openPollLimitUsage", {
    defaultValue: "{openCount} of {limit}",
    openCount,
    limit,
  });
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">{label}</span>
        <span
          className={cn(
            "text-muted-foreground tabular-nums",
            isAtLimit && "text-destructive",
          )}
        >
          {usageText}
        </span>
      </div>
      <StackedProgress
        role="progressbar"
        aria-label={t("openPolls", { defaultValue: "Open polls" })}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(openCount, limit)}
        aria-valuetext={usageText}
      >
        <StackedProgressFill value={openCount / limit}>
          <StackedProgressSegment
            className={cn(
              "grow",
              isAtLimit ? "bg-destructive-solid" : "bg-green-500",
            )}
          />
        </StackedProgressFill>
      </StackedProgress>
    </div>
  );
}
