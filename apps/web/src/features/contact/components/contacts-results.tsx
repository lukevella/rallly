"use client";

import { PagePagination } from "@/components/page-pagination";
import { useContactsNavigation } from "../client";

/** The list and its pager, dimmed while a search or page change loads. */
export function ContactsResults({
  children,
  page,
  hasNextPage,
}: {
  children: React.ReactNode;
  page: number;
  hasNextPage: boolean;
}) {
  const { isNavigating, startNavigation } = useContactsNavigation();
  return (
    // Dims only once loading outlasts the delay, so a fast change never
    // flickers
    <div
      aria-busy={isNavigating}
      className="transition-opacity duration-200 aria-busy:opacity-50 aria-busy:delay-150"
    >
      {children}
      <PagePagination
        page={page}
        hasNextPage={hasNextPage}
        disabled={isNavigating}
        startTransition={startNavigation}
      />
    </div>
  );
}
