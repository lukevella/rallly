"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import Cookies from "js-cookie";
import { Table2Icon } from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans } from "@/i18n/client";
import { alertBleedClassName } from "./poll-section";
import { RESULTS_VIEW_COOKIE } from "./results-view-cookie";
import { TABLE_VIEW_ALERT_DISMISSED_COOKIE } from "./table-view-alert-cookie";

/** Makes table the saved results view, so later polls open in it too. */
function saveTableView() {
  Cookies.set(RESULTS_VIEW_COOKIE, "table", {
    expires: 365,
    path: "/",
    sameSite: "lax",
  });
}

/** Points hosts used to the old responses table at its new home in Results. */
export function TableViewAlert({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: string | null;
}) {
  const [dismissed, setDismissed] = React.useState(false);

  if (dismissed) {
    return null;
  }

  return (
    <Alert variant="note" className={alertBleedClassName}>
      <Table2Icon aria-hidden="true" />
      <AlertTitle>
        <Trans
          i18nKey="tableViewAlertTitle"
          defaults="Looking for the table view?"
        />
      </AlertTitle>
      <AlertDescription>
        <Trans
          i18nKey="tableViewAlertDescription"
          defaults="It's moved to the Results tab."
        />
      </AlertDescription>
      <AlertAction className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            Cookies.set(TABLE_VIEW_ALERT_DISMISSED_COOKIE, "1", {
              expires: 365,
              path: "/",
              sameSite: "lax",
            });
            setDismissed(true);
            posthog?.capture(
              "poll_page:table_view_alert_dismiss",
              pollEventProperties({ pollId, spaceId }),
            );
          }}
        >
          <Trans i18nKey="tableViewAlertHide" defaults="Hide" />
        </Button>
        <Link
          href={`/polls/${pollId}/results?view=table`}
          className={buttonVariants({ size: "sm" })}
          onAuxClick={(e) => {
            // A middle click opens the table in a new tab without firing onClick.
            if (e.button === 1) {
              saveTableView();
            }
          }}
          onClick={() => {
            saveTableView();
            posthog?.capture(
              "poll_page:table_view_alert_click",
              pollEventProperties({ pollId, spaceId }),
            );
          }}
        >
          <Trans i18nKey="tableViewAlertAction" defaults="Open table view" />
        </Link>
      </AlertAction>
    </Alert>
  );
}
