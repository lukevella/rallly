"use client";

import { cn } from "@rallly/ui";
import { ChevronRightIcon } from "lucide-react";
import React from "react";
import { Trans } from "@/i18n/client";

/**
 * A run of past or upcoming times under a header that collapses it, for when
 * the ballot has both. Past times fade, so the two read apart at a glance.
 */
export function BallotTimesSection({
  kind,
  count,
  open,
  onToggle,
  children,
}: {
  kind: "past" | "upcoming";
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const contentId = React.useId();
  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        // "Past" or "Upcoming" and a count: readable in session replays
        data-replay-unmask=""
        aria-expanded={open}
        aria-controls={contentId}
        onClick={onToggle}
        className="group flex items-center gap-2 rounded-sm font-medium text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            open && "rotate-90",
          )}
        />
        <span>
          {kind === "past" ? (
            <Trans ns="invite" i18nKey="past" defaults="Past" />
          ) : (
            <Trans ns="invite" i18nKey="upcoming" defaults="Upcoming" />
          )}
        </span>
        <span className="rounded-full bg-muted px-1.5 py-px tabular-nums">
          {count}
        </span>
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
      </button>
      <div
        id={contentId}
        className={cn(
          "flex flex-col gap-4 empty:hidden",
          kind === "past" &&
            "opacity-60 transition-opacity focus-within:opacity-100 hover:opacity-100",
        )}
      >
        {children}
      </div>
    </div>
  );
}
