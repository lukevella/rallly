import { Skeleton } from "@rallly/ui/skeleton";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitleSkeleton,
  PageToolbarSkeleton,
} from "@/components/page";
import { PollsListSkeleton } from "@/features/poll/components/polls-list";

export default function Loading() {
  return (
    <PageShell>
      <PageHeader>
        <PageColumn>
          <PageTitleSkeleton />
          <PageToolbarSkeleton tabs={false} filter action />
          {/* The list opens filtered to open polls, which shows a pill */}
          <div aria-hidden className="flex px-4 pb-3">
            <div className="inline-flex h-9 items-center rounded-full border border-input ps-4 pe-10">
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        </PageColumn>
      </PageHeader>
      <PageContent>
        <PageColumn className="pb-8">
          <PollsListSkeleton />
        </PageColumn>
      </PageContent>
    </PageShell>
  );
}
