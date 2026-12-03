import { Skeleton } from "@rallly/ui/skeleton";
import {
  cardSkeletonClassName,
  PollPageSkeleton,
  SectionSkeleton,
} from "../components/poll-page-skeleton";

/** Results' outline: the results card with its header, then Export. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <section className={cardSkeletonClassName}>
        <div className="flex h-15 items-center justify-between gap-4 border-button-outline border-b px-(--panel-inset)">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-48 rounded-control" />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
            key={i}
            className="flex h-14 items-center gap-6 border-button-outline border-b px-(--panel-inset) last:border-b-0"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-2 flex-1 rounded-full" />
            <Skeleton className="h-4 w-10" />
          </div>
        ))}
      </section>
      <SectionSkeleton action description />
    </PollPageSkeleton>
  );
}
