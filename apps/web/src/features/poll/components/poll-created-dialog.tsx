"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import { shortUrl } from "@rallly/utils/absolute-url";
import { ExternalLinkIcon } from "lucide-react";
import type React from "react";
import { Link } from "@/components/link";
import {
  CopyInviteLinkButton,
  InvitePageCard,
} from "@/features/poll/components/invite-page-card";
import { InvitePagePreview } from "@/features/poll/components/invite-page-preview";
import { PollDetails } from "@/features/poll/components/poll-details";
import { Trans } from "@/i18n/client";
import { buildSafeRedirectUrl } from "@/lib/utils/redirect";

/**
 * Shown to a guest once their poll is created: the invite link to share, the
 * page participants see, and the way to manage the poll, which for a guest
 * is to log in. It can't be dismissed: the only ways on are its links. Signed in hosts go straight to the poll's
 * page instead.
 */
export function PollCreatedDialog({
  pollId,
  details,
}: {
  pollId: string;
  /** The settings just chosen on the form, as the poll's page lists them. */
  details: React.ComponentProps<typeof PollDetails>;
}) {
  const inviteLink = shortUrl(`/invite/${pollId}`);

  return (
    <Dialog open disablePointerDismissal onOpenChange={() => {}}>
      <DialogContent
        size="2xl"
        showCloseButton={false}
        data-testid="poll-created-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="pollCreatedDialogTitle" defaults="Poll created" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="pollCreatedDialogDescription"
              defaults="Share the invite link with the people you want to respond."
            />
          </DialogDescription>
        </DialogHeader>
        <InvitePageCard
          inviteLink={inviteLink}
          actions={
            <CopyInviteLinkButton
              inviteLink={inviteLink}
              onCopy={() =>
                posthog?.capture("poll_share:invite_link_copy", {
                  poll_id: pollId,
                })
              }
            />
          }
          preview={<InvitePagePreview inviteLink={inviteLink} />}
          details={<PollDetails {...details} />}
          className="min-w-0 rounded-xl border border-card-border bg-card p-4"
        />
        <DialogFooter>
          <a
            href={inviteLink}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants()}
          >
            <Trans
              i18nKey="pollCreatedDialogViewInvitePage"
              defaults="View invite page"
            />
            <ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
          </a>
          <Link
            href={buildSafeRedirectUrl({
              destination: "/login",
              returnUrl: `/polls/${pollId}`,
            })}
            className={buttonVariants({ variant: "primary" })}
            onClick={() =>
              posthog?.capture("poll_creation:manage_link_click", {
                poll_id: pollId,
                is_guest: true,
              })
            }
          >
            <Trans i18nKey="logInToManage" defaults="Log in to manage" />
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
