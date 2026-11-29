import { Skeleton } from "@rallly/ui/skeleton";
import {
  ListCardSkeleton,
  PollPageSkeleton,
  SectionSkeleton,
} from "./components/poll-page-skeleton";

/** Overview's outline: the invite card, then invitees and participants. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <section className="overflow-hidden rounded-xl bg-card ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]">
        <div className="flex items-start gap-6 p-4 sm:p-5">
          <Skeleton className="h-44 w-64 rounded-lg max-lg:hidden" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
        <div className="flex h-15 items-center justify-between gap-4 border-button-outline border-t bg-gray-50 px-5 dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-8 w-20" />
        </div>
      </section>
      <SectionSkeleton>
        <div className="h-24 rounded-xl bg-card ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]" />
      </SectionSkeleton>
      <SectionSkeleton>
        <ListCardSkeleton rows={4} />
      </SectionSkeleton>
    </PollPageSkeleton>
  );
}
