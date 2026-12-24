"use client";

import { KeyRoundIcon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * A strip above the page for a viewer who can manage what it shows, with the
 * way in as its action. `InviteFrame` leaves room for it from lg.
 */
export function ManageAccessBar({
  children,
  message,
}: {
  children: React.ReactNode;
  /** Replaces "You have manage access". */
  message?: React.ReactNode;
}) {
  const { t } = useTranslation("invite");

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
          {message ?? (
            <Trans
              ns="invite"
              i18nKey="voteAdminBarManageAccess"
              defaults="You have manage access"
            />
          )}
        </span>
      </p>
      {children}
    </aside>
  );
}
