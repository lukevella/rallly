"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Progress } from "@rallly/ui/progress";
import { CircleCheckIcon, MailIcon, Maximize2Icon } from "lucide-react";
import type React from "react";
import { InviteByEmailSheet } from "@/features/poll/components/invite-by-email-sheet";
import {
  InviteeRowMenu,
  InviteeStatusPill,
} from "@/features/poll/components/invitee-list";
import { useSharePollDialog } from "@/features/poll/components/share-dialog";
import type { PollInviteListItem } from "@/features/poll/invite/types";
import type { PollStatus } from "@/features/poll/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { trpc } from "@/trpc/client";
import { PollSectionHeader } from "./poll-section";

const AWAITING_LIMIT = 4;

/**
 * Email invites: an empty state until someone is invited, then how many have
 * responded beside who we're still waiting for. The full list lives in the
 * invite by email sheet. Reads the invite list the sheet keeps fresh, seeded
 * from the server, so sending or removing an invite shows here without a
 * reload.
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
  const share = useSharePollDialog(pollId);

  return (
    <section aria-labelledby="poll-invitees" className="flex flex-col gap-4">
      <PollSectionHeader
        id="poll-invitees"
        title={title}
        action={
          <Button onClick={() => share.open("manual")}>
            <MailIcon data-icon="inline-start" aria-hidden="true" />
            <Trans
              i18nKey="pollStatsInviteByEmail"
              defaults="Invite by email"
            />
          </Button>
        }
      />
      {invites.length === 0 ? (
        <InviteesEmpty />
      ) : (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <InviteesSummary
            invites={invites}
            onViewAll={() => share.open("manual")}
          />
          <AwaitingResponse
            invites={invites}
            onViewAll={() => share.open("manual")}
          />
        </div>
      )}
      <InviteByEmailSheet
        {...share.dialog.dialogProps}
        pollId={pollId}
        pollStatus={pollStatus}
      />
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
      <Progress
        className="h-1.5 bg-gray-200 dark:bg-gray-800"
        value={(responded / invites.length) * 100}
        aria-label={t("pollInviteesProgress", {
          defaultValue: "Invitees who have responded",
        })}
      />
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
    <div className={cn(cardClassName, "flex flex-col overflow-hidden")}>
      <h3 className="border-button-outline border-b px-5 py-3 font-medium text-muted-foreground text-xs uppercase">
        <Trans
          i18nKey="pollInviteesAwaitingResponse"
          defaults="Waiting for a response"
        />
      </h3>
      {awaiting.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-5 py-8 text-center">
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
              className="flex items-center gap-3 py-2 pr-3 pl-5"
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
                className="w-full px-5 py-3 text-start text-muted-foreground text-sm hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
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
