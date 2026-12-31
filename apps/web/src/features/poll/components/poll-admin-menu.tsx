"use client";

import { subject } from "@casl/ability";
import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import {
  CircleStopIcon,
  CopyIcon,
  ExternalLinkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
  UserPlusIcon,
} from "lucide-react";
import { Link } from "@/components/link";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { reopenPollAction } from "@/features/poll/actions";
import { usePoll } from "@/features/poll/client";
import { AssignPollDialog } from "@/features/poll/components/assign-poll-dialog";
import { ClosePollDialog } from "@/features/poll/components/close-poll-dialog";
import { DeletePollDialog } from "@/features/poll/components/delete-poll-dialog";
import { DuplicateDialog } from "@/features/poll/components/duplicate-dialog";
import { NotificationMenuItem } from "@/features/poll/components/poll-notifications";
import { ReopenScheduledPollDialog } from "@/features/poll/components/reopen-scheduled-poll-dialog";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import { pollEventProperties } from "@/features/poll/utils";
import { useSpace } from "@/features/space/client";
import { useAssignees } from "@/features/space/member/client";
import { AssignLabel } from "@/features/space/member/components/assign-member-dialog";
import type { Assignee } from "@/features/space/member/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** The poll admin header's overflow menu. Reads the poll from the poll context. */
export function PollAdminMenu({
  members,
}: {
  /** Who can take over the poll. Empty when it is outside the active space. */
  members: Assignee[];
}) {
  const poll = usePoll();
  const { t } = useTranslation();
  const isFree = useIsFree();
  const duplicateDialog = useDialog();
  const deleteDialog = useDialog();
  const closeDialog = useDialog();
  const reopenScheduledDialog = useDialog();
  const assignDialog = useDialog();
  const { getMemberAbility } = useSpace();
  const organizerId = poll.user?.id ?? null;
  const assignees = useAssignees({ members, currentUserId: organizerId });
  const canAssign =
    assignees.length > 0 &&
    getMemberAbility().can(
      "assign",
      subject("Poll", { spaceId: poll.spaceId, userId: organizerId }),
    );
  // These pages are server rendered; the action refreshes them, so a
  // status change shows.
  const reopenPoll = useSafeAction(reopenPollAction, {
    invalidates: ["search"],
  });

  const handleReopen = async () => {
    const res = await reopenPoll
      .executeOrThrow({ pollId: poll.id })
      // useSafeAction reports the error
      .catch(() => null);
    const refusal = res && getOpenPollLimitRefusal(res);
    if (refusal) {
      showOpenPollLimit("reopen", refusal.usage);
    }
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("pollAdminMenu", { defaultValue: "Poll options" })}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* The header's invite page button is hidden on a phone. */}
          <DropdownMenuItem
            className="md:hidden"
            render={
              <a
                href={poll.inviteLink}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
            onClick={() =>
              posthog?.capture("poll_page:invite_page_open", {
                source: "admin_menu",
                ...pollEventProperties({
                  pollId: poll.id,
                  spaceId: poll.spaceId,
                }),
              })
            }
          >
            <ExternalLinkIcon />
            <Trans i18nKey="invitePage" defaults="Invite page" />
          </DropdownMenuItem>
          <DropdownMenuSeparator className="md:hidden" />
          {poll.status === "scheduled" ? null : (
            <>
              <DropdownMenuItem
                render={<Link href={`/poll/${poll.id}/edit`} />}
              >
                <PencilIcon />
                <Trans i18nKey="edit" defaults="Edit" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {canAssign ? (
            <DropdownMenuItem onClick={() => assignDialog.trigger()}>
              <UserPlusIcon />
              <AssignLabel isAssigned={organizerId !== null} />
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onClick={() => {
              if (isFree) {
                showPayWall({
                  from: "manage-poll",
                  action: "duplicate",
                  pollId: poll.id,
                });
              } else {
                duplicateDialog.trigger();
              }
            }}
          >
            <CopyIcon />
            <Trans i18nKey="duplicate" defaults="Duplicate" />
            {isFree ? <ProBadge /> : null}
          </DropdownMenuItem>
          {poll.status === "open" ? (
            <DropdownMenuItem onClick={() => closeDialog.trigger()}>
              <CircleStopIcon />
              <Trans i18nKey="closePoll" defaults="Close" />
            </DropdownMenuItem>
          ) : null}
          {poll.status === "closed" ? (
            <DropdownMenuItem onClick={handleReopen}>
              <PlayIcon />
              <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
            </DropdownMenuItem>
          ) : null}
          {poll.status === "scheduled" ? (
            <DropdownMenuItem onClick={() => reopenScheduledDialog.trigger()}>
              <PlayIcon />
              <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
            </DropdownMenuItem>
          ) : null}
          <NotificationMenuItem />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <TrashIcon />
            <Trans i18nKey="delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {canAssign ? (
        <AssignPollDialog
          pollId={poll.id}
          members={members}
          currentUserId={organizerId}
          isScheduled={poll.status === "scheduled"}
          redirectTo="/polls"
          {...assignDialog.dialogProps}
        />
      ) : null}
      <DuplicateDialog
        pollId={poll.id}
        pollTitle={poll.title}
        {...duplicateDialog.dialogProps}
      />
      <DeletePollDialog
        pollId={poll.id}
        title={poll.title}
        redirectTo="/polls"
        {...deleteDialog.dialogProps}
      />
      <ClosePollDialog pollId={poll.id} {...closeDialog.dialogProps} />
      <ReopenScheduledPollDialog
        pollId={poll.id}
        eventId={poll.event?.id ?? null}
        {...reopenScheduledDialog.dialogProps}
      />
    </>
  );
}
