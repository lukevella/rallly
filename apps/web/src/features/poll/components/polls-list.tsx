"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { cn } from "@rallly/ui";
import { Badge } from "@rallly/ui/badge";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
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
import { shortUrl } from "@rallly/utils/absolute-url";
import { useMutation } from "@tanstack/react-query";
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
  UsersIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import type React from "react";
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
import { deletePollAction } from "@/features/poll/actions";
import { DuplicateDialog } from "@/features/poll/components/duplicate-dialog";
import { PollStatusLabel } from "@/features/poll/components/poll-status-label";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import type { PollClosedReason, PollStatus } from "@/features/poll/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { trpc } from "@/trpc/client";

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
        <Tooltip>
          <TooltipTrigger
            render={
              <Badge
                size="sm"
                className="relative z-10 hidden shrink-0 cursor-help sm:inline-flex"
              >
                <Trans
                  i18nKey="pollAutoClosedBadge"
                  defaults="Automatically closed"
                />
              </Badge>
            }
          />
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

function PollRowActions({
  id,
  title,
  status,
}: {
  id: string;
  title: string;
  status: PollStatus;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const isFree = useIsFree();
  const { forget } = useListSelection();
  const [, copy] = useCopyToClipboard();
  const deletePollDialog = useDialog();
  const duplicateDialog = useDialog();
  // The list and the status counts are server rendered, so refresh them.
  const refresh = { onSuccess: () => router.refresh() };
  // The action refreshes the server rendered list itself.
  const deletePoll = useMutation(
    mutationOptions(deletePollAction, {
      onSuccess: () => forget(id),
    }),
  );
  const closePoll = trpc.polls.close.useMutation(refresh);
  const reopenPoll = trpc.polls.reopen.useMutation();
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
              <DropdownMenuItem
                render={<Link href={`/poll/${id}/edit?from=admin`} />}
              >
                <PencilIcon />
                <Trans i18nKey="edit" defaults="Edit" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            onClick={() => {
              copy(shortUrl(`/invite/${id}`));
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
                toast.promise(closePoll.mutateAsync({ pollId: id }), {
                  loading: <Trans i18nKey="loading" defaults="Loading..." />,
                  success: (
                    <Trans i18nKey="pollClosed" defaults="Poll closed" />
                  ),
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
                  <Trans i18nKey="loading" defaults="Loading..." />,
                );
                reopenPoll.mutate(
                  { pollId: id },
                  {
                    onSuccess: (res) => {
                      const refusal = getOpenPollLimitRefusal(res);
                      if (refusal) {
                        toast.dismiss(toastId);
                        showOpenPollLimit("reopen", refusal.usage);
                        return;
                      }
                      toast.success(
                        <Trans
                          i18nKey="pollReopened"
                          defaults="Poll reopened"
                        />,
                        { id: toastId },
                      );
                      router.refresh();
                    },
                    onError: () => toast.dismiss(toastId),
                  },
                );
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
      <DuplicateDialog
        pollId={id}
        pollTitle={title}
        {...duplicateDialog.dialogProps}
      />
      <Dialog {...deletePollDialog.dialogProps}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="deletePoll" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deletePollPrompt"
                defaults="Are you sure you want to delete <b>{title}</b>?"
                values={{ title }}
                components={{
                  b: <b className="font-semibold" />,
                }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                deletePollDialog.dismiss();
                toast.promise(deletePoll.mutateAsync({ pollId: id }), {
                  loading: <Trans i18nKey="loading" defaults="Loading..." />,
                  success: (
                    <Trans i18nKey="pollDeleted" defaults="Poll deleted" />
                  ),
                  error: (
                    <Trans
                      i18nKey="pollDeleteError"
                      defaults="Failed to delete poll"
                    />
                  ),
                });
              }}
              loading={deletePoll.isPending}
            >
              <Trans i18nKey="delete" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
      ) : null;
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
  emptyState,
}: {
  polls: PollRow[];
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

  return <DataList table={table} className={gridClassName} />;
}
