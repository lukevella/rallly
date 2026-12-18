"use client";

import { Trans } from "@/i18n/client";

/** Marks where the past times end and the ones still to come begin. */
export function UpcomingTimesDivider() {
  return (
    <div className="flex items-center gap-3 py-1 font-medium text-muted-foreground text-xs">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <span>
        <Trans i18nKey="ballotUpcomingTimes" defaults="Upcoming times" />
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}
