"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { KeyRoundIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Link } from "@/components/link";
import { claimGuestPollAction } from "@/features/poll/actions";
import { Trans, useTranslation } from "@/i18n/client";

function ClaimButton({ pollId }: { pollId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [navigating, setNavigating] = React.useState(false);
  const claim = useMutation(
    mutationOptions(claimGuestPollAction, {
      onSuccess: (data) => {
        if (data.ok) {
          setNavigating(true);
          router.push(`/polls/${pollId}`);
          return;
        }
        toast.error(
          t("claimGuestPollFailed", {
            defaultValue: "This poll could not be added to your account",
          }),
        );
      },
      onError: () => {
        toast.error(
          t("claimGuestPollFailed", {
            defaultValue: "This poll could not be added to your account",
          }),
        );
      },
    }),
  );

  return (
    <Button
      loading={claim.isPending || navigating}
      onClick={() => {
        posthog?.capture("poll_vote:admin_bar_claim_click", {
          poll_id: pollId,
        });
        claim.mutate({ pollId });
      }}
    >
      <Trans i18nKey="addToYourAccount" defaults="Add to your account" />
    </Button>
  );
}

/**
 * A strip above the invite page for anyone who can manage the poll: guests
 * who created it in this browser, members who can manage it, and the
 * organizer signed in with a guest poll's recovery email, who can claim it.
 */
export function AdminBar({
  pollId,
  mode,
}: {
  pollId: string;
  mode: "guest" | "member" | "claim" | "login";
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
      {mode === "claim" ? (
        <ClaimButton pollId={pollId} />
      ) : mode === "login" ? (
        // Logging in moves this browser's guest polls into the account.
        <Link
          className={buttonVariants()}
          href={`/login?redirectTo=${encodeURIComponent(`/polls/${pollId}`)}`}
          onClick={() =>
            posthog?.capture("poll_vote:admin_bar_login_click", {
              poll_id: pollId,
            })
          }
        >
          <Trans i18nKey="logInToManage" defaults="Log in to manage" />
        </Link>
      ) : (
        // Guests manage from the legacy admin page until it is retired.
        <Link
          className={buttonVariants()}
          href={mode === "member" ? `/polls/${pollId}` : `/poll/${pollId}`}
          onClick={() =>
            posthog?.capture("poll_vote:admin_bar_manage_click", {
              poll_id: pollId,
              logged_in: mode === "member",
            })
          }
        >
          <Trans i18nKey="manage" defaults="Manage" />
        </Link>
      )}
    </aside>
  );
}
