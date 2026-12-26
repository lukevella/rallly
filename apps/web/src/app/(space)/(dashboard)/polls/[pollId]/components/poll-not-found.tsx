"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { FileSearchIcon } from "lucide-react";
import { useParams } from "next/navigation";
import React from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";

/**
 * A 404 for a poll that doesn't exist or a path under one that doesn't.
 * Only the first is counted as a missing poll: an unknown tab may sit under
 * a poll that exists.
 */
export function PollNotFound({
  unknownPath = false,
}: {
  unknownPath?: boolean;
}) {
  const { pollId } = useParams<{ pollId: string }>();

  React.useEffect(() => {
    if (unknownPath) {
      return;
    }
    posthog?.capture("poll_admin:not_found_view", {
      poll_id: pollId,
      reason: "missing",
    });
  }, [pollId, unknownPath]);

  return (
    <div className="flex flex-1 items-center justify-center px-4">
      <EmptyState>
        <EmptyStateIcon>
          <FileSearchIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans i18nKey="errors_notFoundTitle" defaults="404 not found" />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="pollNotFoundDescription"
            defaults="We couldn't find the poll you're looking for."
          />
        </EmptyStateDescription>
        <EmptyStateFooter>
          <Link href="/polls" className={buttonVariants()}>
            <Trans i18nKey="viewPolls" defaults="View polls" />
          </Link>
        </EmptyStateFooter>
      </EmptyState>
    </div>
  );
}
