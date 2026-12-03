"use client";

import { cn } from "@rallly/ui";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { Link } from "@/components/link";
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
      className="mx-4 mt-5 flex gap-6 border-border border-b"
    >
      <PollTab
        href={`/polls/${pollId}`}
        onNavigate={navigate}
        current={!onResults && !onActivity}
      >
        <Trans i18nKey="pollTabsOverview" defaults="Overview" />
      </PollTab>
      <PollTab
        href={`/polls/${pollId}/results`}
        onNavigate={navigate}
        current={onResults}
      >
        <Trans i18nKey="pollTabsResults" defaults="Results" />
      </PollTab>
      <PollTab
        href={`/polls/${pollId}/activity`}
        onNavigate={navigate}
        current={onActivity}
      >
        <Trans i18nKey="pollTabsActivity" defaults="Activity" />
      </PollTab>
    </nav>
  );
}

function PollTab({
  href,
  current,
  onNavigate,
  children,
}: {
  href: string;
  current: boolean;
  onNavigate: (href: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onNavigate={(e) => {
        e.preventDefault();
        onNavigate(href);
      }}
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
