import { cn } from "@rallly/ui";
import { Skeleton } from "@rallly/ui/skeleton";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { Trans } from "react-i18next/TransWithoutContext";
import { Link } from "@/components/link";
import { PageSection, PageSectionContent } from "@/components/page-layout";
import { loadApiPollQuota } from "@/features/api-keys/quota/loaders";
import { getQuotaWarningLevel } from "@/features/api-keys/quota/utils";
import { getTranslation } from "@/i18n/server";
import { Time } from "@/lib/datetime/time";
import { ApiPollTierDialog } from "./api-poll-tier-dialog";

type Quota = NonNullable<Awaited<ReturnType<typeof loadApiPollQuota>>>;

async function UnavailableReason({
  reason,
}: {
  reason: NonNullable<Quota["unavailableReason"]>;
}) {
  const { t, i18n } = await getTranslation();
  const billingLink = (
    <Link
      href="/settings/billing"
      className="text-primary underline-offset-4 hover:underline"
    />
  );

  switch (reason) {
    case "payment_due":
      return (
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="apiPollTierPaymentDue"
          defaults="Your last payment failed. Update your payment method in <a>billing settings</a> to change your tier."
          components={{ a: billingLink }}
        />
      );
    case "cancelling":
      return (
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="apiPollTierCancelling"
          defaults="Your plan is set to end. Resume it in <a>billing settings</a> to change your tier."
          components={{ a: billingLink }}
        />
      );
    case "no_subscription":
      return (
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="apiPollTierNoSubscription"
          defaults="This space has no active subscription. <a>Contact us</a> to change your tier."
          components={{
            a: (
              <a
                href="mailto:support@rallly.co"
                className="text-primary underline-offset-4 hover:underline"
              />
            ),
          }}
        />
      );
    case "prices_unavailable":
      return t("apiPollTierPricesUnavailable", {
        defaultValue:
          "Prices could not be loaded. Reload the page to try again.",
      });
  }
}

export async function ApiPollUsage() {
  const quota = await loadApiPollQuota();

  if (!quota) {
    return null;
  }

  const { t, i18n } = await getTranslation();
  const {
    used,
    limit,
    resetAt,
    addonLimit,
    retainedLimit,
    retainedUntil,
    currentTier,
    prices,
    canChange,
    unavailableReason,
    keptOnDowngrade,
    revision,
  } = quota;
  const level = getQuotaWarningLevel({ count: used, limit });
  const usageText = t("apiPollUsageCount", {
    defaultValue: "{used, number} of {limit, number}",
    used,
    limit,
  });
  // The limit is the retained one only while that is what sets it
  const isRetained =
    retainedUntil !== null &&
    retainedLimit === limit &&
    retainedLimit > (addonLimit ?? 0);

  return (
    <PageSection variant="card">
      <PageSectionContent className="space-y-3">
        <div className="flex items-start justify-between gap-4 text-sm">
          <div className="space-y-0.5">
            <h2 className="font-medium">
              {t("apiPollUsageTitle", {
                defaultValue: "API polls",
              })}
            </h2>
            <p className="text-muted-foreground">
              {addonLimit === null
                ? t("apiPollTierIncluded", {
                    defaultValue: "Current tier: Included with Pro",
                  })
                : t("apiPollTierAddon", {
                    defaultValue:
                      "Current tier: {limit, number} polls per month",
                    limit: addonLimit,
                  })}
            </p>
            {isRetained ? (
              <p className="text-muted-foreground">
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="apiPollTierRetained"
                  defaults="Stays at {limit, number} until <date />"
                  values={{ limit }}
                  components={{
                    date: <Time value={retainedUntil} preset="dateLong" />,
                  }}
                />
              </p>
            ) : null}
          </div>
          <ApiPollTierDialog
            hasAddon={currentTier !== null}
            form={
              canChange && prices && revision
                ? { currentTier, prices, keptOnDowngrade, revision }
                : null
            }
          />
        </div>
        <StackedProgress
          role="progressbar"
          aria-label={t("apiPollUsageTitle", {
            defaultValue: "API polls",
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
          <span
            className={cn(
              "tabular-nums",
              level === "at_limit" && "text-destructive",
            )}
          >
            {usageText}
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
        {unavailableReason ? (
          <p className="text-muted-foreground text-sm">
            <UnavailableReason reason={unavailableReason} />
          </p>
        ) : null}
      </PageSectionContent>
    </PageSection>
  );
}

export function ApiPollUsageSkeleton() {
  return (
    <PageSection variant="card">
      <PageSectionContent className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-48" />
          </div>
          <Skeleton className="h-9 w-20" />
        </div>
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-5 w-full" />
      </PageSectionContent>
    </PageSection>
  );
}
