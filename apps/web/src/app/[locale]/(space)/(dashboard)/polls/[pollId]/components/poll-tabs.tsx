"use client";

import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { PageNavTab } from "@/components/page-nav-tab";
import { Trans, useTranslation } from "@/i18n/client";

/** Overview, Results and Activity, each its own page under the poll's header. */
export function PollTabs({ pollId }: { pollId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  // Moves the underline on click instead of after the server responds; the
  // navigation runs in the transition, so the optimistic path holds until the
  // new tab commits and falls back to the real path if it fails.
  const [pathname, setOptimisticPathname] = React.useOptimistic(usePathname());
  const [, startTransition] = React.useTransition();
  const navigate = (href: string) => {
    startTransition(() => {
      setOptimisticPathname(href);
      router.push(href);
    });
  };
  const onResults = pathname.endsWith("/results");
  const onActivity = pathname.endsWith("/activity");
  return (
    <nav
      aria-label={t("pollTabsLabel", { defaultValue: "Poll" })}
      className="mx-4 flex gap-6"
    >
      <PageNavTab
        href={`/polls/${pollId}`}
        onNavigate={navigate}
        current={!onResults && !onActivity}
      >
        <Trans i18nKey="pollTabsOverview" defaults="Overview" />
      </PageNavTab>
      <PageNavTab
        href={`/polls/${pollId}/results`}
        onNavigate={navigate}
        current={onResults}
      >
        <Trans i18nKey="pollTabsResults" defaults="Results" />
      </PageNavTab>
      <PageNavTab
        href={`/polls/${pollId}/activity`}
        onNavigate={navigate}
        current={onActivity}
      >
        <Trans i18nKey="pollTabsActivity" defaults="Activity" />
      </PageNavTab>
    </nav>
  );
}
