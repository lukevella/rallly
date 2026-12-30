import { cn } from "@rallly/ui";
import { Skeleton } from "@rallly/ui/skeleton";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { Trans } from "react-i18next/TransWithoutContext";
import { PageSection, PageSectionContent } from "@/components/page-layout";
import { loadApiPollQuota } from "@/features/api-keys/quota/loaders";
import { getQuotaWarningLevel } from "@/features/api-keys/quota/utils";
import { getTranslation } from "@/i18n/server";
import { Time } from "@/lib/datetime/time";

export async function ApiPollUsage() {
  const quota = await loadApiPollQuota();

  if (!quota) {
    return null;
  }

  const { t, i18n } = await getTranslation();
  const { used, limit, resetAt, addonLimit } = quota;
  const level = getQuotaWarningLevel({ count: used, limit });
  const usageText = t("apiPollUsageCount", {
    defaultValue: "{used, number} of {limit, number}",
    used,
    limit,
  });

  return (
    <PageSection variant="card">
      <PageSectionContent className="space-y-2">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <h2 className="font-medium">
            {t("apiPollUsageTitle", {
              defaultValue: "API polls this month",
            })}
          </h2>
          <span
            className={cn(
              "tabular-nums",
              level === "at_limit"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {usageText}
          </span>
        </div>
        <StackedProgress
          role="progressbar"
          aria-label={t("apiPollUsageTitle", {
            defaultValue: "API polls this month",
          })}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={usageText}
        >
          <StackedProgressFill value={used / limit}>
            <StackedProgressSegment
              className={cn(
                "grow",
                level === "at_limit"
                  ? "bg-destructive-solid"
                  : level === "near_limit"
                    ? "bg-amber-500"
                    : "bg-green-500",
              )}
            />
          </StackedProgressFill>
        </StackedProgress>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-muted-foreground text-sm">
          <span>
            {addonLimit === null
              ? t("apiPollTierIncluded", {
                  defaultValue: "Current tier: Included with Pro",
                })
              : t("apiPollTierAddon", {
                  defaultValue: "Current tier: {limit, number} polls per month",
                  limit: addonLimit,
                })}
          </span>
          <span>
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="apiPollUsageResets"
              defaults="Resets on <date /> (UTC)"
              components={{
                date: <Time value={resetAt} preset="dateLong" timeZone="UTC" />,
              }}
            />
          </span>
        </div>
      </PageSectionContent>
    </PageSection>
  );
}

export function ApiPollUsageSkeleton() {
  return (
    <PageSection variant="card">
      <PageSectionContent className="space-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-5 w-56" />
      </PageSectionContent>
    </PageSection>
  );
}
