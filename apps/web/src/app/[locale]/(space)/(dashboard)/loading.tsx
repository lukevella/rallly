import { Skeleton } from "@rallly/ui/skeleton";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitleSkeleton,
  PageToolbarSkeleton,
} from "@/components/page";
import {
  StatCard,
  StatCardFooter,
  StatCardHeader,
  StatCardStack,
} from "@/components/stat-card";
import { EventsListSkeleton } from "@/features/scheduled-event/components/events-list";

// Shaped like the home page. Other dashboard routes provide their own
// loading.tsx so they don't inherit it.
export default function Loading() {
  return (
    <PageShell>
      <PageHeader>
        <PageColumn className="pb-3">
          <PageTitleSkeleton />
          <Skeleton aria-hidden className="mx-4 mt-2 h-4 w-48" />
        </PageColumn>
      </PageHeader>
      <PageContent>
        <PageColumn className="pb-8">
          <div aria-hidden className="px-4 pt-3">
            <StatCardStack>
              {["a", "b"].map((key) => (
                <StatCard key={key}>
                  <StatCardHeader>
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-7 rounded-lg" />
                      <Skeleton className="h-3.5 w-24" />
                    </div>
                  </StatCardHeader>
                  <StatCardFooter>
                    <Skeleton className="h-8 w-10" />
                  </StatCardFooter>
                </StatCard>
              ))}
            </StatCardStack>
          </div>
          <div className="pt-2">
            <PageToolbarSkeleton />
          </div>
          <EventsListSkeleton />
        </PageColumn>
      </PageContent>
    </PageShell>
  );
}
