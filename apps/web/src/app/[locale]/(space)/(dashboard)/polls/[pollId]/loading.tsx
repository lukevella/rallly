import { Skeleton } from "@rallly/ui/skeleton";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitleSkeleton,
} from "@/components/page";
import { RouterLoadingIndicator } from "@/components/router-loading-indicator";
import { PollBreadcrumb } from "./components/poll-breadcrumb";

/**
 * The page's outline: title and facts, the share bar, then each section's
 * heading over its card: invitees, results and the activity log.
 */
export default function Loading() {
  return (
    <>
      <RouterLoadingIndicator />
      <PageShell menuInNav nav={<PollBreadcrumb />}>
        <PageHeader>
          <PageColumn>
            <PageTitleSkeleton showMenuButton={false} />
            <div aria-hidden className="flex gap-5 px-4 pt-3">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-24" />
            </div>
          </PageColumn>
        </PageHeader>
        <PageContent>
          <PageColumn>
            <div aria-hidden className="flex flex-col gap-4 px-4 pt-6 pb-16">
              <section className="flex h-15 items-center justify-between gap-4 rounded-xl bg-card px-5 shadow-black/5 shadow-lg ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03] dark:shadow-black/20 dark:shadow-md">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-8 w-56" />
              </section>
              <SectionHeadingSkeleton />
              <div className="h-24 rounded-xl bg-card ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]" />
              <SectionHeadingSkeleton />
              <section className="overflow-hidden rounded-xl border border-button-outline bg-card dark:bg-foreground/[0.03]">
                {Array.from({ length: 4 }, (_, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                    key={i}
                    className="flex h-14 items-center gap-4 border-button-outline border-b px-5 last:border-b-0"
                  >
                    <Skeleton className="size-6 rounded-full" />
                    <Skeleton className="h-4 flex-1" />
                  </div>
                ))}
              </section>
              <SectionHeadingSkeleton />
              <section className="flex flex-col gap-4 px-1">
                {Array.from({ length: 3 }, (_, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                    key={i}
                    className="flex items-center gap-3"
                  >
                    <Skeleton className="size-8 rounded-full" />
                    <div className="flex flex-col gap-1.5">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                ))}
              </section>
            </div>
          </PageColumn>
        </PageContent>
      </PageShell>
    </>
  );
}

/** A section's title and the line under it. */
function SectionHeadingSkeleton() {
  return (
    <div className="flex flex-col gap-2 px-1 pt-8">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-4 w-64" />
    </div>
  );
}
