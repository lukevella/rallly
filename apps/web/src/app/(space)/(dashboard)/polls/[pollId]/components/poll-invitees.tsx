"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { CircleCheckIcon, MailIcon, Maximize2Icon } from "lucide-react";
import type React from "react";
import { InviteByEmailDialog } from "@/features/poll/components/invite-by-email-dialog";
import {
  InviteeRowMenu,
  InviteeStatusPill,
} from "@/features/poll/components/invitee-list";
import { InviteesSheet } from "@/features/poll/components/invitees-sheet";
import { useSharePollDialog } from "@/features/poll/components/share-dialog";
import type {
  EmailInviteUsage,
  PollInviteListItem,
} from "@/features/poll/invite/types";
import type { PollStatus } from "@/features/poll/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { trpc } from "@/trpc/client";
import { PollSection, panelClassName } from "./poll-section";

const AWAITING_LIMIT = 4;

/**
 * Email invites, once someone is invited: how many have
 * responded beside who we're still waiting for. The full list lives in the
 * invitees sheet. Reads the invite list every write refetches, seeded
 * from the server, so sending or removing an invite shows here without a
 * reload.
 */
export function PollInvitees({
  pollId,
  pollStatus,
  title,
  initialInvites,
  inviteUsage,
}: {
  pollId: string;
  pollStatus: PollStatus;
  title: React.ReactNode;
  initialInvites: PollInviteListItem[];
  inviteUsage: EmailInviteUsage | null;
}) {
  const { data: invites = initialInvites } = trpc.polls.invites.list.useQuery(
    { pollId },
    { initialData: initialInvites },
  );
  const share = useSharePollDialog(pollId);
  const inviteesSheet = useDialog();
  const overlays = (
    <>
      <InviteByEmailDialog
        {...share.dialog.dialogProps}
        pollId={pollId}
        pollStatus={pollStatus}
        inviteUsage={inviteUsage}
      />
      <InviteesSheet {...inviteesSheet.dialogProps} invites={invites} />
    </>
  );

  // Hidden until someone is invited: the Invite by email tile above starts
  // it. The sheet stays mounted so removing the last invite doesn't close it.
  if (invites.length === 0) {
    return overlays;
  }

  return (
    <PollSection
      id="poll-invitees"
      title={title}
      action={
        <Button variant="ghost" onClick={() => share.open("manual")}>
          <MailIcon data-icon="inline-start" aria-hidden="true" />
          <Trans i18nKey="pollStatsInviteByEmail" defaults="Invite by email" />
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <InviteesSummary invites={invites} onViewAll={inviteesSheet.trigger} />
        <AwaitingResponse invites={invites} onViewAll={inviteesSheet.trigger} />
      </div>
      {overlays}
    </PollSection>
  );
}

/** Responded out of invited, opening the full list in the sheet. */
function InviteesSummary({
  invites,
  onViewAll,
}: {
  invites: PollInviteListItem[];
  onViewAll: () => void;
}) {
  const { t } = useTranslation();
  const responded = invites.filter((invite) => invite.response).length;
  return (
    <div
      className={cn(
        panelClassName,
        "relative flex flex-col justify-between gap-6 px-(--panel-inset) py-5",
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-3 right-3"
        aria-label={t("pollInviteesViewAll", {
          defaultValue: "View all invitees",
        })}
        onClick={onViewAll}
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
      <StackedProgress
        role="img"
        aria-label={t("pollInviteesProgress", {
          defaultValue: "Invitees who have responded",
        })}
      >
        <StackedProgressFill value={responded / invites.length}>
          <StackedProgressSegment className="grow bg-primary" />
        </StackedProgressFill>
      </StackedProgress>
    </div>
  );
}

/** Invitees who haven't responded yet, longest waiting first. */
function AwaitingResponse({
  invites,
  onViewAll,
}: {
  invites: PollInviteListItem[];
  onViewAll: () => void;
}) {
  const awaiting = invites
    .filter((invite) => !invite.response)
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  const shown = awaiting.slice(0, AWAITING_LIMIT);
  const more = awaiting.length - shown.length;
  return (
    <div className={cn(panelClassName, "flex flex-col overflow-hidden")}>
      <h3 className="border-button-outline border-b px-(--panel-inset) py-3 font-medium text-muted-foreground text-xs uppercase">
        <Trans
          i18nKey="pollInviteesAwaitingResponse"
          defaults="Waiting for a response"
        />
      </h3>
      {awaiting.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-(--panel-inset) py-8 text-center">
          <CircleCheckIcon
            aria-hidden="true"
            className="mb-2 size-6 text-muted-foreground"
          />
          <p className="font-medium text-sm">
            <Trans
              i18nKey="pollInviteesAllResponded"
              defaults="Everyone has responded"
            />
          </p>
          <p className="text-muted-foreground text-sm">
            <Trans
              i18nKey="pollInviteesAllRespondedDescription"
              defaults="Every invitee has answered."
            />
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-button-outline">
          {shown.map((invite) => (
            <li
              key={invite.id}
              className="flex items-center gap-3 py-2 pr-3 pl-(--panel-inset) max-sm:pr-2"
            >
              <span className="min-w-0 flex-1 truncate text-sm">
                {invite.email}
              </span>
              <InviteeStatusPill status={invite.status} />
              <span className="shrink-0 whitespace-nowrap text-muted-foreground text-sm">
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
          {more > 0 ? (
            <li>
              <button
                type="button"
                onClick={onViewAll}
                className="w-full px-(--panel-inset) py-3 text-start text-muted-foreground text-sm hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
              >
                <Trans
                  i18nKey="pollInviteesAwaitingMore"
                  defaults="{count, plural, one {1 more} other {# more}}"
                  values={{ count: more }}
                />
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
