"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { LockIcon } from "lucide-react";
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
import { signOut } from "@/lib/auth-client";

/**
 * A poll that exists but that the signed in user can't manage. Usually a
 * respondent who was sent the organizer's link, or the organizer signed in
 * with a different account than the one that created it, or the organizer of
 * a guest poll that is not in their account.
 */
export function PollNoAccess({
  pollId,
  email,
}: {
  pollId: string;
  email: string;
}) {
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  React.useEffect(() => {
    posthog?.capture("poll_admin:not_found_view", {
      poll_id: pollId,
      reason: "no_access",
    });
  }, [pollId]);

  return (
    <div className="flex flex-1 items-center justify-center px-4">
      <EmptyState>
        <EmptyStateIcon>
          <LockIcon />
        </EmptyStateIcon>
        <EmptyStateTitle as="h1">
          <Trans
            i18nKey="pollNoAccessTitle"
            defaults="You can't manage this poll"
          />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="pollNoAccessDescription"
            defaults="If you were invited to respond, go to the invite page. If you created it as a guest, you can get it back there with your recovery email. If you created it with an account, you may be signed in with a different one. You're signed in as <b>{email}</b>."
            values={{ email }}
            components={{ b: <strong className="text-foreground" /> }}
          />
        </EmptyStateDescription>
        <EmptyStateFooter className="flex flex-wrap justify-center gap-2">
          <Link
            href={`/invite/${pollId}`}
            className={buttonVariants({ variant: "primary" })}
            onClick={() =>
              posthog?.capture("poll_admin:no_access_respond_click", {
                poll_id: pollId,
              })
            }
          >
            <Trans i18nKey="pollNoAccessRespond" defaults="Go to invite page" />
          </Link>
          <Button
            loading={isSigningOut}
            onClick={() => {
              posthog?.capture("poll_admin:no_access_logout_click", {
                poll_id: pollId,
              });
              setIsSigningOut(true);
              signOut()
                .catch(() => {
                  // Reload even if sign out fails: the server re-renders
                  // from the real cookie state.
                })
                .finally(() => {
                  // Signed out, this page sends them to log in and back.
                  window.location.reload();
                });
            }}
          >
            <Trans i18nKey="logout" defaults="Logout" />
          </Button>
        </EmptyStateFooter>
      </EmptyState>
    </div>
  );
}
