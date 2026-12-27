"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { toast } from "@rallly/ui/sonner";
import { appUrl } from "@rallly/utils/absolute-url";
import { useRouter } from "next/navigation";
import * as React from "react";
import { ManageAccessBar } from "@/components/invite-frame/manage-access-bar";
import { Link } from "@/components/link";
import { claimGuestPollAction } from "@/features/poll/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { invalidateBrowserQueries } from "@/lib/query-client";
import { buildSafeRedirectUrl } from "@/lib/utils/redirect";

function ClaimButton({ pollId }: { pollId: string }) {
  const { t } = useTranslation("invite");
  const router = useRouter();
  const [navigating, setNavigating] = React.useState(false);
  const showClaimFailed = () =>
    toast.error(
      t("claimGuestPollFailed", {
        defaultValue: "This poll could not be added to your account",
      }),
    );
  const [isPending, startTransition] = React.useTransition();

  // Calls the action directly: a server action needs no query client, and
  // useAction's executeAsync rethrows a failed request as an unhandled
  // rejection.
  const handleClaim = () =>
    startTransition(async () => {
      try {
        const result = await claimGuestPollAction({ pollId });
        if (!result?.data?.ok) {
          showClaimFailed();
          return;
        }
      } catch {
        showClaimFailed();
        return;
      }
      // The poll moved into a space; cached lists such as the command menu's
      // poll index must not keep the old answer.
      invalidateBrowserQueries();
      setNavigating(true);
      router.push(appUrl(`/polls/${pollId}`));
    });

  return (
    <Button
      loading={isPending || navigating}
      onClick={() => {
        posthog?.capture("poll_vote:admin_bar_claim_click", {
          poll_id: pollId,
        });
        handleClaim();
      }}
    >
      <Trans
        ns="invite"
        i18nKey="addToYourAccount"
        defaults="Add to your account"
      />
    </Button>
  );
}

/**
 * The manage access bar for anyone who can manage the poll: guests who
 * created it in this browser, members who can manage it, and the organizer
 * signed in with a guest poll's recovery email, who can claim it. Managing
 * takes an account, so a guest's way in is the login page, which brings them
 * back to the poll.
 */
export function AdminBar({
  pollId,
  mode,
}: {
  pollId: string;
  mode: "guest" | "member" | "claim";
}) {
  return (
    <ManageAccessBar
      message={
        mode === "guest" ? (
          <Trans
            ns="invite"
            i18nKey="voteAdminBarCreatedPoll"
            defaults="You created this poll"
          />
        ) : undefined
      }
    >
      {mode === "claim" ? (
        <ClaimButton pollId={pollId} />
      ) : (
        <Link
          className={buttonVariants()}
          href={appUrl(
            mode === "member"
              ? `/polls/${pollId}`
              : buildSafeRedirectUrl({
                  destination: "/login",
                  returnUrl: `/polls/${pollId}`,
                }),
          )}
          onClick={() =>
            posthog?.capture("poll_vote:admin_bar_manage_click", {
              poll_id: pollId,
              logged_in: mode === "member",
            })
          }
        >
          {mode === "member" ? (
            <Trans ns="invite" i18nKey="manage" defaults="Manage" />
          ) : (
            <Trans
              ns="invite"
              i18nKey="logInToManage"
              defaults="Log in to manage"
            />
          )}
        </Link>
      )}
    </ManageAccessBar>
  );
}
