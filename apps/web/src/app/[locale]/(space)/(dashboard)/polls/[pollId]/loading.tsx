import { Card, CardContent } from "@rallly/ui/card";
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
      <Card>
        <CardContent className="flex items-start gap-6">
          <Skeleton className="h-44 w-64 rounded-lg max-lg:hidden" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-24" />
          </div>
        </CardContent>
      </Card>
      <SectionSkeleton>
        <div className="h-24 rounded-xl bg-card ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]" />
      </SectionSkeleton>
      <SectionSkeleton>
        <ListCardSkeleton rows={4} />
      </SectionSkeleton>
    </PollPageSkeleton>
  );
}
