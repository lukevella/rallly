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
  DownloadIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
} from "lucide-react";
import type * as React from "react";
import { Link } from "@/components/link";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { closePollAction, reopenPollAction } from "@/features/poll/actions";
import { usePoll } from "@/features/poll/client";
import { DeletePollDialog } from "@/features/poll/components/delete-poll-dialog";
import { DuplicateDialog } from "@/features/poll/components/duplicate-dialog";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { useCsvExporter } from "./manage-poll/use-csv-exporter";
import { NotificationMenuItem } from "./poll-notifications";

function OpenCloseToggle() {
  const poll = usePoll();
  // The poll is served from the layout's server props; the actions refresh
  // them, which is what makes the new status show.
  const openPoll = useSafeAction(reopenPollAction);
  const closePoll = useSafeAction(closePollAction);

  if (poll.status === "closed") {
    return (
      <DropdownMenuItem
        onClick={() => {
          // The menu unmounts this item as it closes, so the result is
          // handled here: a hook callback would no longer run.
          openPoll.executeOrThrow({ pollId: poll.id }).then(
            (res) => {
              const refusal = res && getOpenPollLimitRefusal(res);
              if (refusal) {
                showOpenPollLimit("reopen", refusal.usage);
              }
            },
            // useSafeAction reports the error
            () => {},
          );
        }}
      >
        <PlayIcon />
        <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
      </DropdownMenuItem>
    );
  } else {
    return (
      <DropdownMenuItem
        onClick={() => {
          closePoll.execute({ pollId: poll.id });
        }}
      >
        <CircleStopIcon />
        <Trans i18nKey="closePoll" defaults="Close" />
      </DropdownMenuItem>
    );
  }
}

const ManagePoll: React.FunctionComponent<{
  disabled?: boolean;
}> = ({ disabled }) => {
  const poll = usePoll();
  const { t } = useTranslation();

  const deletePollDialog = useDialog();
  const duplicateDialog = useDialog();
  const isFree = useIsFree();
  const { exportToCsv } = useCsvExporter();
  // Edits made after booking would never reach the booked event.
  const canEdit = poll.status !== "scheduled";
  const canChangeStatus =
    poll.status !== "scheduled" && poll.status !== "canceled";

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("manage", { defaultValue: "Manage" })}
              disabled={disabled}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canEdit ? (
            <>
              <DropdownMenuItem
                render={<Link href={`/poll/${poll.id}/edit`} />}
              >
                <PencilIcon />
                <Trans i18nKey="edit" defaults="Edit" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}
          {canChangeStatus ? (
            <>
              <OpenCloseToggle />
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem onClick={exportToCsv}>
            <DownloadIcon />
            <Trans i18nKey="exportToCsv" defaults="Export to CSV" />
          </DropdownMenuItem>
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
          <NotificationMenuItem />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deletePollDialog.trigger()}
          >
            <TrashIcon />
            <Trans i18nKey="delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeletePollDialog
        pollId={poll.id}
        title={poll.title}
        redirectTo="/polls"
        {...deletePollDialog.dialogProps}
      />
      <DuplicateDialog
        pollId={poll.id}
        pollTitle={poll.title}
        {...duplicateDialog.dialogProps}
      />
    </>
  );
};

export default ManagePoll;
