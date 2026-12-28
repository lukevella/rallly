"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Avatar, AvatarFallback } from "@rallly/ui/avatar";
import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import copy from "copy-to-clipboard";
import {
  LinkIcon,
  MailIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { usePoll } from "@/features/poll/client";
import { revokePollInviteAction } from "@/features/poll/invite/actions";
import type { PollInviteStatus } from "@/features/poll/invite/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function InviteeStatusPill({ status }: { status: PollInviteStatus }) {
  const label = {
    sent: <Trans i18nKey="inviteStatusSent" defaults="Sent" />,
    opened: <Trans i18nKey="inviteStatusOpened" defaults="Opened" />,
    responded: <Trans i18nKey="inviteStatusResponded" defaults="Responded" />,
  }[status];

  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full px-2 font-medium text-xs",
        status === "responded" &&
          "bg-green-500/10 text-green-700 dark:text-green-400",
        status === "opened" && "bg-sky-500/10 text-sky-700 dark:text-sky-400",
        status === "sent" &&
          "bg-white text-muted-foreground ring-1 ring-black/10 ring-inset dark:bg-white/10 dark:ring-white/10",
      )}
    >
      {label}
    </span>
  );
}

/**
 * The per invitee link is the only thing that joins a response to its
 * invite, so a host who reaches someone through another channel copies
 * this rather than the generic invite link. Removing is offered only while
 * the invite is pending: a converted one belongs to the response.
 */
export function InviteeRowMenu({
  inviteId,
  email,
  status,
  inviteUrl,
}: {
  inviteId: string;
  email: string;
  status: PollInviteStatus;
  inviteUrl: string;
}) {
  const poll = usePoll();
  const { t } = useTranslation();

  // useSafeAction refetches the list after success, which is what drops the
  // row, so the result is handled at the call site: a hook callback would
  // not run once the row unmounts.
  const revoke = useSafeAction(revokePollInviteAction, {
    invalidates: ["polls.invites"],
  });

  const revokeInvite = () => {
    revoke.executeOrThrow({ pollId: poll.id, inviteId }).then(
      (data) => {
        if (data.ok) {
          toast(
            t("shareDialogInviteRemoved", {
              defaultValue: "Invite for {email} removed",
              email,
            }),
          );
          return;
        }
        toast.error(
          data.reason === "alreadyResponded"
            ? t("shareDialogAlreadyResponded", {
                defaultValue: "{email} has already responded",
                email,
              })
            : t("actionErrorNotFound", {
                defaultValue: "The resource was not found",
              }),
        );
      },
      // useSafeAction reports the error
      () => {},
    );
  };

  const copyInviteUrl = () => {
    if (!copy(inviteUrl)) {
      toast.error(
        t("shareDialogCopyFailed", {
          defaultValue: "Couldn't copy the link. Try again.",
        }),
      );
      return;
    }
    toast(
      t("shareDialogPersonalLinkCopied", {
        defaultValue: "Personal link for {email} copied",
        email,
      }),
    );
    posthog?.capture("poll_share:invitee_link_copy", {
      poll_id: poll.id,
      status,
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label={t("inviteeRowOptions", {
              defaultValue: "Options for {email}",
              email,
            })}
            variant="ghost"
            size="icon"
            className="shrink-0"
          />
        }
      >
        <MoreHorizontalIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={copyInviteUrl}>
          <LinkIcon />
          <Trans
            i18nKey="shareDialogCopyPersonalLink"
            defaults="Copy personal link"
          />
        </DropdownMenuItem>
        {status !== "responded" ? (
          <DropdownMenuItem
            variant="destructive"
            disabled={revoke.isPending}
            onClick={revokeInvite}
          >
            <Trash2Icon />
            <Trans i18nKey="shareDialogRemoveInvite" defaults="Remove invite" />
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** An avatar and the name when there is one, otherwise a mail icon and the address alone. */
export function InviteeIdentity({
  email,
  name,
}: {
  email: string;
  name: string | null;
}) {
  return (
    <>
      <span aria-hidden="true" className="shrink-0">
        {name ? (
          <OptimizedAvatarImage size="md" name={name} />
        ) : (
          <Avatar>
            <AvatarFallback>
              <MailIcon className="size-4" />
            </AvatarFallback>
          </Avatar>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{name ?? email}</span>
        {name ? (
          <span className="block truncate text-muted-foreground text-xs">
            {email}
          </span>
        ) : null}
      </span>
    </>
  );
}

export function InviteeRow({
  inviteId,
  email,
  name,
  status,
  inviteUrl,
}: {
  email: string;
  name: string | null;
  status: PollInviteStatus;
  // Both absent on preview rows.
  inviteId?: string;
  inviteUrl?: string;
}) {
  return (
    <li className="flex min-h-12 items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-accent has-[:focus-visible]:bg-accent">
      <InviteeIdentity email={email} name={name} />
      <InviteeStatusPill status={status} />
      {inviteId && inviteUrl ? (
        <InviteeRowMenu
          inviteId={inviteId}
          email={email}
          status={status}
          inviteUrl={inviteUrl}
        />
      ) : null}
    </li>
  );
}

const PREVIEW_ROWS: { email: string; status: PollInviteStatus }[] = [
  { email: "jessie@example.com", status: "responded" },
  { email: "michael@example.com", status: "opened" },
  { email: "priya@example.com", status: "sent" },
  { email: "tomas@example.com", status: "sent" },
];

/**
 * A faded, inert sample list rendered behind the empty state so the section
 * shows what it will look like before anyone is invited.
 */
export function InviteeListPreview() {
  return (
    <ul
      aria-hidden="true"
      inert
      className="pointer-events-none select-none [mask-image:radial-gradient(ellipse_at_center,transparent,rgba(0,0,0,0.1))]"
    >
      {PREVIEW_ROWS.map((row) => (
        <InviteeRow
          key={row.email}
          email={row.email}
          name={null}
          status={row.status}
        />
      ))}
    </ul>
  );
}
