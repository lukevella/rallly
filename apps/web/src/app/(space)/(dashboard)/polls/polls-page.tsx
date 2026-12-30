"use client";

import { buttonVariants } from "@rallly/ui";
import { CircleStopIcon, InboxIcon, SearchXIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import React from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { Link } from "@/components/link";
import {
  ListSelectionArea,
  ListSelectionProvider,
} from "@/components/list-selection";
import {
  PageActions,
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitle,
  PageToolbar,
} from "@/components/page";
import { PagePagination } from "@/components/page-pagination";
import { SearchInput } from "@/components/search-input";
import type { PollsStatusFilter } from "@/features/poll/components/polls-active-filters";
import { PollsActiveFilters } from "@/features/poll/components/polls-active-filters";
import { PollsBulkDelete } from "@/features/poll/components/polls-bulk-delete";
import { PollsFilterMenu } from "@/features/poll/components/polls-filter-menu";
import type { PollStatus } from "@/features/poll/schema";
import { useSpace } from "@/features/space/client";
import { UNASSIGNED_MEMBER } from "@/features/space/member/constants";
import { Trans, useTranslation } from "@/i18n/client";
import { searchParamsSchema } from "./schema";

export function NoOpenPollsEmptyState({
  closedCount,
}: {
  closedCount: number;
}) {
  return (
    <EmptyState className="h-96">
      <EmptyStateIcon>
        <CircleStopIcon />
      </EmptyStateIcon>
      <EmptyStateTitle>
        <Trans i18nKey="noOpenPolls" defaults="No open polls" />
      </EmptyStateTitle>
      <EmptyStateDescription>
        <Trans
          i18nKey="noOpenPollsDescription"
          defaults="Polls close automatically once all of their dates have passed. You have {count, plural, one {1 closed poll} other {# closed polls}}."
          values={{ count: closedCount }}
        />
      </EmptyStateDescription>
      <EmptyStateFooter className="flex flex-wrap justify-center gap-2">
        <Link
          href="?status=closed"
          className={buttonVariants({ variant: "primary" })}
        >
          <Trans i18nKey="viewClosedPolls" defaults="View closed polls" />
        </Link>
        <Link href="/new" className={buttonVariants()}>
          <Trans i18nKey="createPoll" defaults="Create poll" />
        </Link>
      </EmptyStateFooter>
    </EmptyState>
  );
}

export function PollsEmptyState() {
  return (
    <EmptyState className="h-96">
      <EmptyStateIcon>
        <InboxIcon />
      </EmptyStateIcon>
      <EmptyStateTitle>
        <Trans i18nKey="noPolls" defaults="No polls" />
      </EmptyStateTitle>
      <EmptyStateDescription>
        <Trans
          i18nKey="noPollsDescription"
          defaults="Get started by creating a new poll."
        />
      </EmptyStateDescription>
      <EmptyStateFooter>
        <Link href="/new" className={buttonVariants()}>
          <Trans i18nKey="createPoll" defaults="Create poll" />
        </Link>
      </EmptyStateFooter>
    </EmptyState>
  );
}

export function NoMatchingPollsEmptyState() {
  return (
    <EmptyState className="h-96">
      <EmptyStateIcon>
        <SearchXIcon />
      </EmptyStateIcon>
      <EmptyStateTitle>
        <Trans i18nKey="noMatchingPolls" defaults="No polls found" />
      </EmptyStateTitle>
      <EmptyStateDescription>
        <Trans
          i18nKey="noMatchingPollsDescription"
          defaults="No polls match your search and filters."
        />
      </EmptyStateDescription>
      <EmptyStateFooter>
        <Link
          href="?status=all"
          replace
          scroll={false}
          className={buttonVariants()}
        >
          <Trans i18nKey="clearFilters" defaults="Clear filters" />
        </Link>
      </EmptyStateFooter>
    </EmptyState>
  );
}

export function PollsPage({
  members,
  showUnassignedFilter,
  usageMeter,
  list,
  page,
  hasNextPage,
  selection,
}: {
  members: { userId: string; name: string; image?: string }[];
  /** The viewer is an admin and there are polls nobody is assigned to. */
  showUnassignedFilter: boolean;
  usageMeter: React.ReactNode;
  list: React.ReactNode;
  page: number;
  hasNextPage: boolean;
  /** The server read the list came from, for the bulk actions. */
  selection: {
    spaceId: string;
    status?: PollStatus;
    q?: string;
    member?: string;
    total: number;
    asOf: Date;
  };
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { t } = useTranslation();
  // Filter and page changes are server navigations inside a transition, so
  // the current list stays on screen until the new one is rendered.
  const [isNavigating, startNavigation] = React.useTransition();
  const { data: space } = useSpace();
  // Filtering by member is pointless when the space restricts this member
  // to their own polls.
  const showMemberFilter = space.shared;

  const { status, q, member } = searchParamsSchema.parse(
    Object.fromEntries(searchParams.entries()),
  );
  // The URL only updates once the server render lands, so the menu and the
  // pills show the picked filters for the duration of the navigation.
  const [filters, setOptimisticFilters] = React.useOptimistic({
    status,
    member,
  });
  const setFilters = (next: {
    status: PollsStatusFilter;
    member: string | undefined;
  }) => {
    const params = new URLSearchParams(searchParams);
    // No status means open, so "all" has to be spelled out.
    if (next.status === "open") {
      params.delete("status");
    } else {
      params.set("status", next.status);
    }
    if (next.member) {
      params.set("member", next.member);
    } else {
      params.delete("member");
    }
    params.delete("page");
    startNavigation(() => {
      setOptimisticFilters(next);
      router.replace(`?${params}`, { scroll: false });
    });
  };
  const selectedMember = showMemberFilter
    ? members.find(({ userId }) => userId === filters.member)
    : undefined;

  return (
    // The selection outlives a page change and clears when the space or a
    // filter changes.
    <ListSelectionProvider
      scope={JSON.stringify([space.id, status, q, member])}
    >
      <PageShell>
        <PageHeader>
          <PageColumn>
            <PageTitle>
              <Trans i18nKey="polls" defaults="Polls" />
            </PageTitle>
            <PageToolbar className="pt-6">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <SearchInput
                  className="min-w-40 flex-1 sm:min-w-48"
                  placeholder={t("searchPollsPlaceholder", {
                    defaultValue: "Search polls by title...",
                  })}
                  startTransition={startNavigation}
                />
                <PollsFilterMenu
                  status={filters.status}
                  onStatusChange={(next) =>
                    setFilters({ ...filters, status: next })
                  }
                  member={filters.member}
                  onMemberChange={(next) =>
                    setFilters({ ...filters, member: next })
                  }
                  members={showMemberFilter ? members : undefined}
                  showUnassigned={showUnassignedFilter}
                />
              </div>
              <PageActions>
                {usageMeter}
                <Link
                  href="/new"
                  className={buttonVariants({ variant: "primary" })}
                >
                  <Trans i18nKey="create" defaults="Create" />
                </Link>
              </PageActions>
            </PageToolbar>
            <PollsActiveFilters
              status={filters.status}
              onStatusClear={() => setFilters({ ...filters, status: "all" })}
              member={selectedMember}
              isUnassigned={
                showUnassignedFilter && filters.member === UNASSIGNED_MEMBER
              }
              onMemberClear={() =>
                setFilters({ ...filters, member: undefined })
              }
            />
          </PageColumn>
        </PageHeader>
        <PageContent className="flex flex-col">
          <PageColumn className="flex flex-1 flex-col pb-8">
            {/* Around the empty states too, so deleting every poll doesn't
              drop focus */}
            <ListSelectionArea>
              {/* Dims only once loading outlasts the delay, so a fast change
                never flickers; restores at once when the new list lands */}
              <div
                aria-busy={isNavigating}
                className="transition-opacity duration-200 aria-busy:opacity-50 aria-busy:delay-150"
              >
                {list}
                <PagePagination
                  page={page}
                  hasNextPage={hasNextPage}
                  disabled={isNavigating}
                  startTransition={startNavigation}
                />
              </div>
              <PollsBulkDelete {...selection} isNavigating={isNavigating} />
            </ListSelectionArea>
          </PageColumn>
        </PageContent>
      </PageShell>
    </ListSelectionProvider>
  );
}
