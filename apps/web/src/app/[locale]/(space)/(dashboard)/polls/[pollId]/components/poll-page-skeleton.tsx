import { Skeleton } from "@rallly/ui/skeleton";
import type React from "react";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitleSkeleton,
} from "@/components/page";
import { RouterLoadingIndicator } from "@/components/router-loading-indicator";
import { PollBreadcrumb } from "./poll-breadcrumb";

/** The shared header's outline (title, facts, tabs) over a page's own. */
export function PollPageSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <>
      <RouterLoadingIndicator />
      <PageShell menuInNav nav={<PollBreadcrumb />}>
        <PageHeader>
          <PageColumn className="max-w-4xl">
            <PageTitleSkeleton showMenuButton={false} />
            <div aria-hidden className="flex gap-5 px-4 pt-3">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-24" />
            </div>
            <div
              aria-hidden
              className="mx-4 mt-5 flex gap-6 border-border border-b py-3"
            >
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-16" />
            </div>
          </PageColumn>
        </PageHeader>
        <PageContent>
          <PageColumn className="max-w-4xl">
            <div aria-hidden className="flex flex-col gap-10 px-4 pt-6 pb-16">
              {children}
            </div>
          </PageColumn>
        </PageContent>
      </PageShell>
    </>
  );
}

/** A section: its title and the line under it, over its content. */
export function SectionSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 px-1">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-64" />
      </div>
      {children}
    </div>
  );
}

/** A card of list rows, as the results and participants draw them. */
export function ListCardSkeleton({ rows }: { rows: number }) {
  return (
    <section className="overflow-hidden rounded-xl border border-button-outline bg-card dark:bg-foreground/[0.03]">
      {Array.from({ length: rows }, (_, i) => (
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
  );
}
