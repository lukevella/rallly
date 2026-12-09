"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { KeyRoundIcon } from "lucide-react";
import { Link } from "@/components/link";
import { Trans, useTranslation } from "@/i18n/client";

/** A strip above the invite page for anyone who can manage the poll. */
export function AdminBar({
  pollId,
  loggedIn,
}: {
  pollId: string;
  loggedIn: boolean;
}) {
  const { t } = useTranslation();

  return (
    // A shade darker than the page in either theme, so it reads as set into
    // the page rather than part of it.
    <aside
      data-admin-bar
      aria-label={t("manageAccess", { defaultValue: "Manage access" })}
      className="inset-shadow-sm flex h-12 shrink-0 items-center gap-x-1 border-gray-300 border-b bg-gray-200 px-4 text-sm dark:border-gray-800 dark:bg-gray-900 dark:lg:bg-[oklch(0.18_0.006_var(--gray-hue))]"
    >
      <p className="mr-auto flex min-w-0 items-center gap-2">
        <KeyRoundIcon aria-hidden className="size-4 shrink-0 opacity-75" />
        <span className="truncate">
          <Trans
            i18nKey="voteAdminBarManageAccess"
            defaults="You have manage access"
          />
        </span>
      </p>
      {/* A guest is sent to log in first, which moves the poll to their
          account. */}
      <Link
        className={buttonVariants()}
        href={`/polls/${pollId}`}
        onClick={() =>
          posthog?.capture("poll_vote:admin_bar_manage_click", {
            poll_id: pollId,
            logged_in: loggedIn,
          })
        }
      >
        {loggedIn ? (
          <Trans i18nKey="manage" defaults="Manage" />
        ) : (
          <Trans
            i18nKey="voteAdminBarLogInToManage"
            defaults="Log in to manage"
          />
        )}
      </Link>
    </aside>
  );
}
