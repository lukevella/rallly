import { Skeleton } from "@rallly/ui/skeleton";
import { PollPageSkeleton } from "../components/poll-page-skeleton";

/** Results' outline: the card's header over the list of dates. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <section className="overflow-hidden rounded-xl border border-button-outline bg-card dark:bg-foreground/[0.03]">
        <div className="flex h-15 items-center justify-between gap-4 border-button-outline border-b px-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-48 rounded-control" />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
            key={i}
            className="flex h-14 items-center gap-4 border-button-outline border-b px-5 last:border-b-0"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-2 flex-1" />
          </div>
        ))}
      </section>
    </PollPageSkeleton>
  );
}
