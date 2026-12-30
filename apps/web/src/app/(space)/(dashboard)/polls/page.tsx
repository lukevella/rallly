import type { Metadata } from "next";
import { Suspense } from "react";
import { PollsList } from "@/features/poll/components/polls-list";
import { OpenPollUsageMeter } from "@/features/poll/limit/components/open-poll-usage-meter";
import { loadOptionalOpenPollUsage } from "@/features/poll/limit/loaders";
import {
  loadHasUnassignedPolls,
  loadPollStatusCounts,
  loadPolls,
} from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { UNASSIGNED_MEMBER } from "@/features/space/member/constants";
import { loadSpaceMembers } from "@/features/space/member/loaders";
import { getTranslation } from "@/i18n/server";
import {
  NoMatchingPollsEmptyState,
  NoOpenPollsEmptyState,
  PollsEmptyState,
  PollsPage,
} from "./polls-page";
import { searchParamsSchema } from "./schema";

async function OpenPollUsageSlot() {
  const usage = await loadOptionalOpenPollUsage();
  return usage ? <OpenPollUsageMeter usage={usage} /> : null;
}

export default async function Page(props: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [space, searchParams] = await Promise.all([
    loadActiveSpace(),
    props.searchParams,
  ]);
  const { status, q, member, page, pageSize } =
    searchParamsSchema.parse(searchParams);
  // Ignore a member URL param when the filter is hidden — a bookmarked
  // ?member= URL would otherwise show an empty list with no visible
  // control to clear it.
  const isMemberVisible =
    member === UNASSIGNED_MEMBER ? space.role === "admin" : space.shared;
  const visibleMember = isMemberVisible ? member : undefined;

  const [counts, members, hasUnassigned, result] = await Promise.all([
    loadPollStatusCounts(),
    loadSpaceMembers(),
    loadHasUnassignedPolls(),
    loadPolls({
      status: status === "all" ? undefined : status,
      q,
      member: visibleMember,
      page,
      pageSize,
    }),
  ]);

  const hasFilters = Boolean(q || visibleMember);
  // The counts leave out the unassigned polls of a space without collaboration.
  const hasPolls =
    Object.values(counts).some((count) => count > 0) ||
    (visibleMember === UNASSIGNED_MEMBER && hasUnassigned);

  const emptyState = !hasPolls ? (
    <PollsEmptyState />
  ) : status === "open" && !hasFilters && counts.closed > 0 ? (
    <NoOpenPollsEmptyState closedCount={counts.closed} />
  ) : (
    <NoMatchingPollsEmptyState />
  );

  return (
    <PollsPage
      members={members.map(({ userId, name, image }) => ({
        userId,
        name,
        image,
      }))}
      showUnassignedFilter={
        hasUnassigned || visibleMember === UNASSIGNED_MEMBER
      }
      usageMeter={
        <Suspense fallback={null}>
          <OpenPollUsageSlot />
        </Suspense>
      }
      list={
        <PollsList
          polls={result.polls}
          members={members.map(({ userId, name, image, isOwner }) => ({
            userId,
            name,
            image,
            isOwner,
          }))}
          emptyState={emptyState}
        />
      }
      page={page}
      hasNextPage={result.hasNextPage}
      selection={{
        spaceId: space.id,
        status: status === "all" ? undefined : status,
        q,
        member: visibleMember,
        total: result.total,
        asOf: result.asOf,
      }}
    />
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("polls", {
      defaultValue: "Polls",
    }),
  };
}
