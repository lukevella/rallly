import { Skeleton } from "@rallly/ui/skeleton";
import {
  ListCardSkeleton,
  PollPageSkeleton,
  SectionHeadingSkeleton,
} from "./components/poll-page-skeleton";

/** Overview's outline: the share bar, then invitees and participants. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <section className="flex h-15 items-center justify-between gap-4 rounded-xl bg-card px-5 shadow-black/5 shadow-lg ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03] dark:shadow-black/20 dark:shadow-md">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-8 w-56" />
      </section>
      <SectionHeadingSkeleton />
      <div className="h-24 rounded-xl bg-card ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]" />
      <SectionHeadingSkeleton />
      <ListCardSkeleton rows={4} />
    </PollPageSkeleton>
  );
}
