import { cn } from "@rallly/ui";
import { Card, CardContent } from "@rallly/ui/card";
import { Skeleton } from "@rallly/ui/skeleton";
import {
  cardSkeletonClassName,
  ListCardSkeleton,
  PollPageSkeleton,
  SectionSkeleton,
} from "./components/poll-page-skeleton";

/**
 * Overview's outline: the three action tiles, the invite card with its
 * preview and facts, then invitees and participants.
 */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder tiles
              key={i}
              className={cn(
                cardSkeletonClassName,
                "flex h-14 items-center gap-3 px-3",
              )}
            >
              <Skeleton className="size-8 rounded-lg" />
              <Skeleton className="h-4 w-28" />
            </div>
          ))}
        </div>
        <Card>
          <CardContent className="flex items-start gap-6">
            <Skeleton className="h-48 w-64 shrink-0 rounded-lg max-lg:hidden" />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-72 max-w-full" />
              </div>
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-40" />
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-48" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      <SectionSkeleton action>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div
            className={cn(
              cardSkeletonClassName,
              "flex flex-col justify-between gap-6 p-5",
            )}
          >
            <div className="flex flex-col gap-2">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="h-1.5 w-full" />
          </div>
          <div className={cardSkeletonClassName}>
            <div className="border-button-outline border-b px-5 py-3">
              <Skeleton className="h-4 w-40" />
            </div>
            {Array.from({ length: 3 }, (_, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                key={i}
                className="flex h-13 items-center gap-3 border-button-outline border-b px-5 last:border-b-0"
              >
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      </SectionSkeleton>
      <SectionSkeleton>
        <ListCardSkeleton rows={4} />
      </SectionSkeleton>
    </PollPageSkeleton>
  );
}
