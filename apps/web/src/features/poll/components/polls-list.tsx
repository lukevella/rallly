"use client";

import { subject } from "@casl/ability";
import { cn } from "@rallly/ui";
import { badgeVariants } from "@rallly/ui/badge";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { Skeleton } from "@rallly/ui/skeleton";
import { toast } from "@rallly/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { shareUrl } from "@rallly/utils/absolute-url";
import {
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  CircleStopIcon,
  CopyIcon,
  LinkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
  UserPlusIcon,
  UsersIcon,
  UserXIcon,
} from "lucide-react";
import React from "react";
import { useCopyToClipboard } from "react-use";
import {
  DataList,
  DataListCell,
  DataListRoot,
  DataListRow,
} from "@/components/data-list";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { Link } from "@/components/link";
import {
  ListSelectionCheckbox,
  useListSelection,
} from "@/components/list-selection";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { closePollAction, reopenPollAction } from "@/features/poll/actions";
import type { PollAssignee } from "@/features/poll/components/assign-poll-dialog";
import { AssignPollDialog } from "@/features/poll/components/assign-poll-dialog";
import { DeletePollDialog } from "@/features/poll/components/delete-poll-dialog";
import { DuplicateDialog } from "@/features/poll/components/duplicate-dialog";
import { PollStatusLabel } from "@/features/poll/components/poll-status-label";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import type { PollClosedReason, PollStatus } from "@/features/poll/schema";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

type PollRow = {
  id: string;
  title: string;
  status: PollStatus;
  closedReason: PollClosedReason | null;
  participantCount: number;
  user: { name: string; image: string | null } | null;
};

function PollTitleLink({
  id,
  title,
  status,
  closedReason,
}: {
  id: string;
  title: string;
  status: PollStatus;
  closedReason: PollClosedReason | null;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <HoverPrefetchLink
        className="min-w-0 truncate text-sm outline-none after:absolute after:inset-0"
        href={`/polls/${id}`}
      >
        {title}
      </HoverPrefetchLink>
      {status === "closed" && closedReason === "auto" && (
        <Tooltip toggleable>
          <TooltipTrigger
            className={cn(
              badgeVariants({ size: "sm" }),
              "relative z-10 hidden shrink-0 cursor-help sm:inline-flex",
            )}
          >
            <Trans
              i18nKey="pollAutoClosedBadge"
              defaults="Automatically closed"
            />
          </TooltipTrigger>
          <TooltipContent>
            <Trans
              i18nKey="pollAutoClosedTooltip"
              defaults="This poll was closed automatically because all of its dates have passed. You can reopen it at any time."
            />
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

// The columns are static, so the members reach the row menus through context.
const AssigneesContext = React.createContext<PollAssignee[]>([]);

function PollRowActions({
  id,
  title,
  status,
  isUnassigned,
}: {
  id: string;
  title: string;
  status: PollStatus;
  isUnassigned: boolean;
}) {
  const { t } = useTranslation();
  const isFree = useIsFree();
  const { forget } = useListSelection();
  const [, copy] = useCopyToClipboard();
  const deletePollDialog = useDialog();
  const assignDialog = useDialog();
  const members = React.useContext(AssigneesContext);
  const { data: space, getMemberAbility } = useSpace();
  const canAssign =
    isUnassigned &&
    getMemberAbility().can(
      "assign",
      subject("Poll", { spaceId: space.id, userId: null }),
    );
  const duplicateDialog = useDialog();
  // The actions refresh the server rendered list and status counts.
  const closePoll = useSafeAction(closePollAction, { invalidates: ["search"] });
  const reopenPoll = useSafeAction(reopenPollAction, {
    invalidates: ["search"],
  });
  return (
    <div className="relative z-10 flex items-center gap-x-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("moreOptions", {
                defaultValue: "More options",
              })}
              variant="ghost"
              size="icon"
              className="size-8 rounded-control-sm"
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* Same grouping as the poll page's menu */}
          {status === "scheduled" ? null : (
            <>
              <DropdownMenuItem render={<Link href={`/poll/${id}/edit`} />}>
                <PencilIcon />
                <Trans i18nKey="edit" defaults="Edit" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {canAssign ? (
            <DropdownMenuItem onClick={() => assignDialog.trigger()}>
              <UserPlusIcon />
              <Trans i18nKey="assign" defaults="Assign" />
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onClick={() => {
              copy(shareUrl(`/invite/${id}`));
              toast.success(t("linkCopied", { defaultValue: "Link copied" }));
            }}
          >
            <LinkIcon />
            <Trans i18nKey="copyLink" defaults="Copy link" />
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              if (isFree) {
                showPayWall({
                  from: "polls-list",
                  action: "duplicate",
                  pollId: id,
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
          {status === "open" && (
            <DropdownMenuItem
              onClick={() => {
                toast.promise(closePoll.executeOrThrow({ pollId: id }), {
                  loading: t("loading", { defaultValue: "Loading..." }),
                  success: t("pollClosed", { defaultValue: "Poll closed" }),
                });
              }}
            >
              <CircleStopIcon />
              <Trans i18nKey="closePoll" defaults="Close" />
            </DropdownMenuItem>
          )}
          {status === "closed" && (
            <DropdownMenuItem
              onClick={() => {
                const toastId = toast.loading(
                  t("loading", { defaultValue: "Loading..." }),
                );
                // Settled from the promise, not hook callbacks: the action
                // refreshes the list, which can unmount this row before
                // those callbacks would run.
                reopenPoll
                  .executeOrThrow({ pollId: id })
                  .then((res) => {
                    const refusal = res && getOpenPollLimitRefusal(res);
                    if (refusal) {
                      toast.dismiss(toastId);
                      showOpenPollLimit("reopen", refusal.usage);
                      return;
                    }
                    toast.success(
                      t("pollReopened", { defaultValue: "Poll reopened" }),
                      { id: toastId },
                    );
                  })
                  .catch(() => toast.dismiss(toastId));
              }}
            >
              <PlayIcon />
              <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deletePollDialog.trigger()}
          >
            <TrashIcon />
            <span>
              <Trans i18nKey="deleteMenuItem" defaults="Delete" />
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {canAssign ? (
        <AssignPollDialog
          pollId={id}
          members={members}
          // It can leave the list, and must not stay selected out of sight
          onAssigned={() => forget(id)}
          {...assignDialog.dialogProps}
        />
      ) : null}
      <DuplicateDialog
        pollId={id}
        pollTitle={title}
        {...duplicateDialog.dialogProps}
      />
      <DeletePollDialog
        pollId={id}
        title={title}
        onDeleted={() => forget(id)}
        {...deletePollDialog.dialogProps}
      />
    </div>
  );
}

function PollCheckbox({ id, title }: { id: string; title: string }) {
  const { t } = useTranslation();
  return (
    <ListSelectionCheckbox
      id={id}
      label={t("pollsListSelectPoll", {
        defaultValue: "Select {title}",
        title,
      })}
    />
  );
}

const columnHelper = createColumnHelper<PollRow>();

const columns = [
  columnHelper.display({
    id: "select",
    header: () => <Trans i18nKey="pollsListSelect" defaults="Select" />,
    cell: ({ row }) => (
      <PollCheckbox id={row.original.id} title={row.original.title} />
    ),
  }),
  columnHelper.accessor("title", {
    header: () => <Trans i18nKey="title" defaults="Title" />,
    cell: ({ row }) => (
      <PollTitleLink
        id={row.original.id}
        title={row.original.title}
        status={row.original.status}
        closedReason={row.original.closedReason}
      />
    ),
  }),
  columnHelper.accessor("status", {
    header: () => <Trans i18nKey="pollsListStatus" defaults="Status" />,
    cell: ({ getValue }) => <PollStatusLabel status={getValue()} />,
  }),
  columnHelper.accessor("participantCount", {
    header: () => <Trans i18nKey="participants" defaults="Participants" />,
    meta: {
      className: "hidden justify-end text-muted-foreground text-sm sm:flex",
    },
    cell: ({ getValue }) => (
      <span className="flex items-center gap-1.5 tabular-nums">
        <UsersIcon aria-hidden className="size-4" />
        <span aria-hidden>{getValue()}</span>
        <span className="sr-only">
          <Trans
            i18nKey="participantCount"
            defaults="{count, plural, =0 {No participants} one {1 participant} other {# participants}}"
            values={{ count: getValue() }}
          />
        </span>
      </span>
    ),
  }),
  columnHelper.accessor("user", {
    header: () => <Trans i18nKey="pollsListOrganizer" defaults="Organizer" />,
    meta: { className: "hidden sm:flex" },
    cell: ({ getValue }) => {
      const user = getValue();
      return user ? (
        <Tooltip>
          <TooltipTrigger className="relative z-10">
            <OptimizedAvatarImage
              size="sm"
              name={user.name}
              src={user.image ?? undefined}
            />
          </TooltipTrigger>
          <TooltipContent>{user.name}</TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger className="relative z-10 flex size-6 items-center justify-center rounded-full border border-dashed text-muted-foreground">
            <UserXIcon aria-hidden className="size-3.5" />
            <span className="sr-only">
              <Trans i18nKey="unassigned" defaults="Unassigned" />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <Trans i18nKey="unassigned" defaults="Unassigned" />
          </TooltipContent>
        </Tooltip>
      );
    },
  }),
  columnHelper.display({
    id: "actions",
    header: () => <Trans i18nKey="pollsListActions" defaults="Actions" />,
    cell: ({ row }) => (
      <PollRowActions
        id={row.original.id}
        title={row.original.title}
        status={row.original.status}
        isUnassigned={row.original.user === null}
      />
    ),
  }),
];

const gridClassName =
  "grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto_auto]";

const skeletonTitleWidths = ["w-56", "w-40", "w-64", "w-48", "w-36", "w-52"];

export function PollsListSkeleton() {
  return (
    <DataListRoot aria-hidden className={gridClassName}>
      {skeletonTitleWidths.map((width) => (
        <DataListRow key={width} className="hover:bg-transparent">
          <DataListCell>
            <Skeleton className="size-4 rounded-[4px]" />
          </DataListCell>
          <DataListCell>
            <Skeleton className={cn("h-4 max-w-full", width)} />
          </DataListCell>
          <DataListCell className="gap-2">
            <Skeleton className="size-1.5 rounded-full" />
            <Skeleton className="h-3.5 w-10" />
          </DataListCell>
          <DataListCell className="hidden justify-end sm:flex">
            <Skeleton className="h-3.5 w-8" />
          </DataListCell>
          <DataListCell className="hidden sm:flex">
            <Skeleton className="size-6 rounded-full" />
          </DataListCell>
          <DataListCell>
            <div className="size-8" />
          </DataListCell>
        </DataListRow>
      ))}
    </DataListRoot>
  );
}

export function PollsList({
  polls,
  members,
  emptyState,
}: {
  polls: PollRow[];
  members: PollAssignee[];
  emptyState: React.ReactNode;
}) {
  const table = useReactTable({
    data: polls,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (poll) => poll.id,
  });

  if (polls.length === 0) {
    return emptyState;
  }

  return (
    <AssigneesContext value={members}>
      <DataList table={table} className={gridClassName} />
    </AssigneesContext>
  );
}
