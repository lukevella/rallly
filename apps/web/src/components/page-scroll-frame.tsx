"use client";

import { cn } from "@rallly/ui";
import React from "react";

/**
 * PageShell's scroll area, the whole page height, with the top bar stuck to
 * its top. The bar gains a bottom border once the content has scrolled,
 * marking where the content slides under it. The scrollbar's space is always
 * kept, so a page that scrolls and one that doesn't line up the same.
 */
export function PageScrollFrame({
  nav,
  navActions,
  children,
}: React.PropsWithChildren<{
  nav?: React.ReactNode;
  navActions?: React.ReactNode;
}>) {
  const [scrolled, setScrolled] = React.useState(false);

  return (
    <div
      data-slot="page-scroll"
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]",
        // Breathing room where the hidden empty bar would be.
        !nav && !navActions && "max-md:pt-4",
      )}
      onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
    >
      <div
        className={cn(
          // Always a border, transparent at the top, so the bar never resizes.
          "sticky top-0 z-30 flex h-12 shrink-0 items-center gap-4 border-b bg-background px-4 transition-colors md:h-14",
          scrolled ? "border-border" : "border-transparent",
          // An empty bar keeps titles level across pages on wide screens; on
          // phones it would only be a gap above the title.
          !nav && !navActions && "max-md:hidden",
        )}
      >
        <div className="min-w-0 flex-1">{nav}</div>
        {navActions ? (
          <div className="flex shrink-0 items-center gap-2">{navActions}</div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
