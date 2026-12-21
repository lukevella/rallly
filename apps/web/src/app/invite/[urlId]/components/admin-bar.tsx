"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { toast } from "@rallly/ui/sonner";
import { useRouter } from "next/navigation";
import { useAction } from "next-safe-action/hooks";
import * as React from "react";
import { ManageAccessBar } from "@/components/invite-frame/manage-access-bar";
import { Link } from "@/components/link";
import { claimGuestPollAction } from "@/features/poll/actions";
import { Trans, useTranslation } from "@/i18n/client";

function ClaimButton({ pollId }: { pollId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [navigating, setNavigating] = React.useState(false);
  const showClaimFailed = () =>
    toast.error(
      t("claimGuestPollFailed", {
        defaultValue: "This poll could not be added to your account",
      }),
    );
  // useAction, not useMutation: a server action needs no query client
  const claim = useAction(claimGuestPollAction, {
    onSuccess: ({ data }) => {
      if (data.ok) {
        setNavigating(true);
        router.push(`/polls/${pollId}`);
        return;
      }
      showClaimFailed();
    },
    onError: showClaimFailed,
  });

  return (
    <Button
      loading={claim.isPending || navigating}
      onClick={() => {
        posthog?.capture("poll_vote:admin_bar_claim_click", {
          poll_id: pollId,
        });
        claim.execute({ pollId });
      }}
    >
      <Trans i18nKey="addToYourAccount" defaults="Add to your account" />
    </Button>
  );
}

/**
 * The manage access bar for anyone who can manage the poll: guests who
 * created it in this browser, members who can manage it, and the organizer
 * signed in with a guest poll's recovery email, who can claim it.
 */
export function AdminBar({
  pollId,
  mode,
}: {
  pollId: string;
  mode: "guest" | "member" | "claim";
}) {
  return (
    <ManageAccessBar>
      {mode === "claim" ? (
        <ClaimButton pollId={pollId} />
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
    </ManageAccessBar>
  );
}
