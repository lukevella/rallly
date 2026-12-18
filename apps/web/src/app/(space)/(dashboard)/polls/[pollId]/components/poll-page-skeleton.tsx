import { Skeleton } from "@rallly/ui/skeleton";
import type React from "react";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitleSkeleton,
} from "@/components/page";
import { PollBreadcrumb } from "./poll-breadcrumb";
import { panelClassName } from "./poll-section";

/** The shared header's outline (title and the three tabs), while the poll loads. */
export function PollPageShellSkeleton() {
  return (
    <PageShell menuInNav nav={<PollBreadcrumb />}>
      <PageHeader>
        <PageColumn>
          <PageTitleSkeleton showMenuButton={false} />
          {/* As tall as the metadata line under the title. */}
          <div aria-hidden className="mt-1 flex h-5 items-center px-4">
            <Skeleton className="h-4 w-48" />
          </div>
        </PageColumn>
      </PageHeader>
      {/* As tall as the real tabs, so nothing shifts when they load. */}
      <div aria-hidden className="mt-5 border-border border-b">
        <PageColumn>
          <div className="mx-4 -mb-px flex h-11 items-center gap-6">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
        </PageColumn>
      </div>
      <PageContent />
    </PageShell>
  );
}

/** A tab's content outline, under the header the layout keeps in place. */
export function PollPageSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div aria-hidden className="flex flex-col gap-8">
      {children}
    </div>
  );
}

/** A section: its title (and button, if it has one) over its content. */
export function SectionSkeleton({
  action = false,
  description = false,
  children,
}: {
  action?: boolean;
  description?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="sm:px-1">
        <div className="flex h-9 items-center justify-between gap-4">
          <Skeleton className="h-5 w-24" />
          {action ? <Skeleton className="h-9 w-36 rounded-control" /> : null}
        </div>
        {description ? <Skeleton className="mt-2 h-4 w-72" /> : null}
      </div>
      {children}
    </div>
  );
}

/** The card surface every section's content sits on, bleeding like `PollPanel`. */
export const cardSkeletonClassName = `overflow-hidden ${panelClassName}`;

/** A card of list rows, as the participants draw them. */
export function ListCardSkeleton({ rows }: { rows: number }) {
  return (
    <section className={cardSkeletonClassName}>
      {Array.from({ length: rows }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
          key={i}
          className="flex h-14 items-center gap-4 border-button-outline border-b px-(--panel-inset) last:border-b-0"
        >
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-4 flex-1" />
        </div>
      ))}
    </section>
  );
}
