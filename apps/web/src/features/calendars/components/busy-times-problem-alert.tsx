"use client";

import { Alert, AlertDescription } from "@rallly/ui/alert";
import { AlertTriangleIcon } from "lucide-react";
import { Link } from "@/components/link";
import type { BusyTimesProblem } from "@/features/calendars/types";
import { Trans } from "@/i18n/client";

/** Says that the busy times shown are incomplete, and what to do about it. */
export function BusyTimesProblemAlert({
  problem,
}: {
  problem: BusyTimesProblem;
}) {
  // In a new tab, so an unfinished poll or booking stays open.
  const components = {
    a: <Link href="/settings/calendars" target="_blank" />,
  };
  return (
    <Alert variant="warning">
      <AlertTriangleIcon />
      <AlertDescription>
        {problem === "access_revoked" ? (
          <Trans
            ns="app"
            i18nKey="busyTimesAccessRevoked"
            defaults="We can't access one of your calendar accounts, so some conflicts may be missing. <a>Connect it again</a>"
            components={components}
          />
        ) : (
          <Trans
            ns="app"
            i18nKey="busyTimesUnavailable"
            defaults="We couldn't check all of your calendars, so some conflicts may be missing. If this continues, <a>check your calendar settings</a>."
            components={components}
          />
        )}
      </AlertDescription>
    </Alert>
  );
}
