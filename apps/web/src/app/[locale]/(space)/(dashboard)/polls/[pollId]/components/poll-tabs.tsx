"use client";

import { cn } from "@rallly/ui";
import { usePathname } from "next/navigation";
import type React from "react";
import { Link } from "@/components/link";
import { Trans, useTranslation } from "@/i18n/client";

/** Overview, Results and Activity, each its own page under the poll's header. */
export function PollTabs({ pollId }: { pollId: string }) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const onResults = pathname.endsWith("/results");
  const onActivity = pathname.endsWith("/activity");
  return (
    <nav
      aria-label={t("pollTabsLabel", { defaultValue: "Poll" })}
      className="mx-4 mt-5 flex gap-6 border-border border-b"
    >
      <PollTab href={`/polls/${pollId}`} current={!onResults && !onActivity}>
        <Trans i18nKey="pollTabsOverview" defaults="Overview" />
      </PollTab>
      <PollTab href={`/polls/${pollId}/results`} current={onResults}>
        <Trans i18nKey="pollTabsResults" defaults="Results" />
      </PollTab>
      <PollTab href={`/polls/${pollId}/activity`} current={onActivity}>
        <Trans i18nKey="pollTabsActivity" defaults="Activity" />
      </PollTab>
    </nav>
  );
}

function PollTab({
  href,
  current,
  children,
}: {
  href: string;
  current: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "-mb-px flex items-center border-b-2 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        current
          ? "border-foreground text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
