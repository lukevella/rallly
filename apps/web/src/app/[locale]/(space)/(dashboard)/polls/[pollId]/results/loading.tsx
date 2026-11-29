import { Skeleton } from "@rallly/ui/skeleton";
import {
  ListCardSkeleton,
  PollPageSkeleton,
} from "../components/poll-page-skeleton";

/** Results' outline: the view controls over the list of dates. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <div className="flex flex-col gap-4">
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-48 rounded-control" />
        </div>
        <ListCardSkeleton rows={6} />
      </div>
    </PollPageSkeleton>
  );
}
