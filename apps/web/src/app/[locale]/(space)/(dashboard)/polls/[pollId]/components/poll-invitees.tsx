"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { MailIcon, Maximize2Icon, MessageSquareDashedIcon } from "lucide-react";
import type React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import {
  InviteeRowMenu,
  InviteeStatusPill,
} from "@/features/poll/components/invitee-list";
import type { PollInviteListItem } from "@/features/poll/invite/types";
import type { PollStatus } from "@/features/poll/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { trpc } from "@/trpc/client";
import { ShareButton } from "./share-button";

const RECENT_LIMIT = 4;

/**
 * Email invites: an empty state until someone is invited, then how many have
 * responded beside who responded most recently. Reads the invite list the
 * share dialog keeps fresh, seeded from the server, so sending or removing
 * an invite shows here without a reload.
 */
export function PollInvitees({
  pollId,
  pollStatus,
  title,
  initialInvites,
}: {
  pollId: string;
  pollStatus: PollStatus;
  title: React.ReactNode;
  initialInvites: PollInviteListItem[];
}) {
  const { data: invites = initialInvites } = trpc.polls.invites.list.useQuery(
    { pollId },
    { initialData: initialInvites },
  );

  return (
    <section aria-labelledby="poll-invitees" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4 px-1">
        <div className="min-w-0">
          <h2 id="poll-invitees" className="font-medium text-sm">
            {title}
          </h2>
          <p className="mt-1 text-muted-foreground text-sm">
            <Trans
              i18nKey="pollInviteesDescription"
              defaults="Send each person their own link and see who has responded."
            />
          </p>
        </div>
        <ShareButton pollId={pollId} pollStatus={pollStatus} />
      </div>
      {invites.length === 0 ? (
        <InviteesEmpty />
      ) : (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <InviteesSummary invites={invites} />
          <RecentlyResponded invites={invites} />
        </div>
      )}
    </section>
  );
}

const cardClassName =
  "rounded-xl border border-button-outline bg-card text-card-foreground dark:bg-foreground/[0.03]";

function InviteesEmpty() {
  return (
    <div className={cn(cardClassName, "flex items-center gap-4 px-5 py-4")}>
      <MailIcon
        aria-hidden="true"
        className="size-6 shrink-0 text-muted-foreground"
      />
      <div className="min-w-0">
        <p className="font-medium text-sm">
          <Trans i18nKey="pollInviteesEmptyTitle" defaults="No invites sent" />
        </p>
        <p className="text-muted-foreground text-sm">
          <Trans
            i18nKey="pollInviteesEmptyDescription"
            defaults="Invite people by email to send each of them a personal link."
          />
        </p>
      </div>
    </div>
  );
}

/** Responded out of invited, opening the full list. */
function InviteesSummary({ invites }: { invites: PollInviteListItem[] }) {
  const { t } = useTranslation();
  const listDialog = useDialog();
  const responded = invites.filter((invite) => invite.response).length;
  const awaiting = invites.length - responded;
  return (
    <div
      className={cn(
        cardClassName,
        "relative flex flex-col justify-between gap-6 p-5",
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-3 right-3"
        aria-label={t("pollInviteesViewAll", {
          defaultValue: "View all invitees",
        })}
        onClick={() => listDialog.trigger()}
      >
        <Maximize2Icon aria-hidden="true" />
      </Button>
      <div>
        <p className="text-3xl tabular-nums">
          {responded}
          <span className="ml-1 text-lg text-muted-foreground">
            /{invites.length}
          </span>
        </p>
        <p className="mt-1 text-muted-foreground text-sm">
          <Trans i18nKey="pollInviteesResponded" defaults="Responded" />
        </p>
      </div>
      <p className="text-muted-foreground text-sm">
        <Trans
          i18nKey="pollInviteesAwaitingCount"
          defaults="{count} awaiting"
          values={{ count: awaiting }}
        />
      </p>
      <Dialog {...listDialog.dialogProps}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="pollInviteesHeading" defaults="Invitees" />
            </DialogTitle>
          </DialogHeader>
          <InviteeList invites={invites} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The latest responses from invitees, newest first. */
function RecentlyResponded({ invites }: { invites: PollInviteListItem[] }) {
  const recent = invites
    .flatMap((invite) =>
      invite.response ? [{ ...invite, response: invite.response }] : [],
    )
    .sort(
      (a, b) =>
        b.response.respondedAt.getTime() - a.response.respondedAt.getTime(),
    )
    .slice(0, RECENT_LIMIT);
  return (
    <div className={cn(cardClassName, "flex flex-col overflow-hidden")}>
      <h3 className="border-button-outline border-b px-5 py-3 font-medium text-muted-foreground text-xs uppercase">
        <Trans
          i18nKey="pollInviteesRecentlyResponded"
          defaults="Recently responded"
        />
      </h3>
      {recent.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-5 py-8 text-center">
          <MessageSquareDashedIcon
            aria-hidden="true"
            className="mb-2 size-6 text-muted-foreground"
          />
          <p className="font-medium text-sm">
            <Trans
              i18nKey="pollInviteesNoResponses"
              defaults="No responses yet"
            />
          </p>
          <p className="text-muted-foreground text-sm">
            <Trans
              i18nKey="pollInviteesNoResponsesDescription"
              defaults="When invitees respond, you'll see them here."
            />
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-button-outline">
          {recent.map((invite) => (
            <li key={invite.id} className="flex items-center gap-3 px-5 py-2.5">
              <OptimizedAvatarImage size="sm" name={invite.response.name} />
              <span className="min-w-0 flex-1 truncate text-sm">
                {invite.response.name}
                <span className="ml-2 text-muted-foreground max-sm:hidden">
                  {invite.email}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-muted-foreground text-sm">
                <RelativeTime value={invite.response.respondedAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Every invite with its status, when it went out and its actions. */
function InviteeList({ invites }: { invites: PollInviteListItem[] }) {
  return (
    <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-3">
      {invites.map((invite) => (
        <li
          key={invite.id}
          className="col-span-full grid grid-cols-subgrid items-center rounded-lg px-2 py-1.5 hover:bg-accent"
        >
          <span className="truncate text-sm">{invite.email}</span>
          {/* Kept to its own width; grid cells stretch otherwise. */}
          <span className="flex">
            <InviteeStatusPill status={invite.status} />
          </span>
          <span className="whitespace-nowrap text-end text-muted-foreground text-sm">
            <RelativeTime value={invite.sentAt} />
          </span>
          <InviteeRowMenu
            inviteId={invite.id}
            email={invite.email}
            status={invite.status}
            inviteUrl={invite.inviteUrl}
          />
        </li>
      ))}
    </ul>
  );
}
