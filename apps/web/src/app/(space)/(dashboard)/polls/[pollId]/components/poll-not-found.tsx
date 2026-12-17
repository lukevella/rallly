import { buttonVariants } from "@rallly/ui";
import { FileSearchIcon } from "lucide-react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";

/** A 404 for a poll that doesn't exist or a path under one that doesn't. */
export function PollNotFound() {
  return (
    <div className="flex flex-1 items-center justify-center">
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
