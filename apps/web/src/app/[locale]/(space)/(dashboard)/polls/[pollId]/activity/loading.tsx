import { Skeleton } from "@rallly/ui/skeleton";
import { PollPageSkeleton } from "../components/poll-page-skeleton";

/** Activity's outline: a column of events down the rail. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <div className="flex flex-col gap-9 px-1">
        {Array.from({ length: 4 }, (_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
            key={i}
            className="flex gap-3"
          >
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="flex flex-col gap-2 pt-1.5">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
    </PollPageSkeleton>
  );
}
