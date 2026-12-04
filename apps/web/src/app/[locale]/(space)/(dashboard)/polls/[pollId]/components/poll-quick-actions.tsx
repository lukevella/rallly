"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import copy from "copy-to-clipboard";
import type { LucideIcon } from "lucide-react";
import { BarChart3Icon, CheckIcon, LinkIcon, MailIcon } from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { usePoll } from "@/features/poll/client";
import { InviteByEmailSheet } from "@/features/poll/components/invite-by-email-sheet";
import { useSharePollDialog } from "@/features/poll/components/share-dialog";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import { requiresProForEmailInvites } from "@/features/poll/invite/utils";
import type { PollStatus } from "@/features/poll/schema";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";

/** What a host does most here: share the poll, then see results. */
export function PollQuickActions({
  pollId,
  pollStatus,
  inviteLink,
  inviteUsage,
}: {
  pollId: string;
  pollStatus: PollStatus;
  inviteLink: string;
  inviteUsage: EmailInviteUsage | null;
}) {
  const share = useSharePollDialog(pollId);
  const isFree = useIsFree();
  // A free space with an allowance opens the sheet, which shows what is
  // left and, once it is spent, the way to upgrade.
  const requiresPro = requiresProForEmailInvites({
    enforced: useFeatureFlag("emailInviteQuota"),
    tier: isFree ? "hobby" : "pro",
  });
  return (
    // One bleeding panel of rows on a phone, three cards from sm.
    <div className="grid max-sm:-mx-(--page-gutter) max-sm:divide-y max-sm:divide-button-outline max-sm:border-button-outline max-sm:border-y max-sm:bg-card sm:grid-cols-3 sm:gap-3 max-sm:dark:bg-foreground/[0.03]">
      <CopyInviteLinkTile inviteLink={inviteLink} />
      <button
        type="button"
        className={tileClassName}
        onClick={() => {
          if (requiresPro) {
            showPayWall({ from: "poll-quick-actions", pollId });
            return;
          }
          share.open("manual");
        }}
      >
        <TileIcon Icon={MailIcon} tone="violet" />
        <Trans i18nKey="pollStatsInviteByEmail" defaults="Invite by email" />
        {requiresPro ? <ProBadge className="ms-auto" /> : null}
      </button>
      <InviteByEmailSheet
        {...share.dialog.dialogProps}
        pollId={pollId}
        pollStatus={pollStatus}
        inviteUsage={inviteUsage}
      />
      <Link href={`/polls/${pollId}/results`} className={tileClassName}>
        <TileIcon Icon={BarChart3Icon} tone="pink" />
        <Trans i18nKey="pollQuickActionsViewResults" defaults="View results" />
      </Link>
    </div>
  );
}

const tileClassName =
  "flex h-14 items-center gap-3 px-(--page-gutter) text-start font-medium text-card-foreground text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2 sm:rounded-xl sm:border sm:border-button-outline sm:bg-card sm:px-3 sm:focus-visible:outline-offset-2 dark:hover:bg-foreground/[0.06] sm:dark:bg-foreground/[0.03]";

const toneClassName = {
  blue: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  violet: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  pink: "bg-pink-500/15 text-pink-600 dark:text-pink-400",
  green: "bg-green-500/15 text-green-600 dark:text-green-400",
};

/** A tinted square that tells the tiles apart at a glance. */
function TileIcon({
  Icon,
  tone,
}: {
  Icon: LucideIcon;
  tone: keyof typeof toneClassName;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg",
        toneClassName[tone],
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

/** Reads Copied for two seconds after a copy, in place of a toast. */
function CopyInviteLinkTile({ inviteLink }: { inviteLink: string }) {
  const { t } = useTranslation();
  const poll = usePoll();
  const [copied, setCopied] = React.useState(false);
  const timeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <button
      type="button"
      className={tileClassName}
      onClick={() => {
        posthog?.capture("poll_page:invite_link_copy", {
          source: "quick_actions",
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        });
        if (copy(inviteLink)) {
          setCopied(true);
          clearTimeout(timeout.current);
          timeout.current = setTimeout(() => setCopied(false), 2000);
        }
      }}
    >
      <TileIcon
        Icon={copied ? CheckIcon : LinkIcon}
        tone={copied ? "green" : "blue"}
      />
      {copied ? (
        <Trans i18nKey="copied" defaults="Copied" />
      ) : (
        <Trans i18nKey="copyInviteLink" defaults="Copy invite link" />
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? t("linkCopied", { defaultValue: "Link copied" }) : null}
      </span>
    </button>
  );
}
