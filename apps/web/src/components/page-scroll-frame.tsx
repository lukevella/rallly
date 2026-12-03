"use client";

import { cn } from "@rallly/ui";
import React from "react";

/**
 * PageShell's frame: the whole page height, with the top bar stuck to the
 * top of the viewport while the document scrolls. The bar gains a bottom
 * border once it is stuck, marking where the content slides under it. The
 * scrollbar's space is always kept, so a page that scrolls and one that
 * doesn't line up the same.
 */
export function PageScrollFrame({
  nav,
  navActions,
  children,
}: React.PropsWithChildren<{
  nav?: React.ReactNode;
  navActions?: React.ReactNode;
}>) {
  const sentinelRef = React.useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    // The sentinel sits where the bar starts, so it leaves the viewport the
    // moment the bar sticks.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setScrolled(!entry.isIntersecting);
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={cn(
        "relative flex flex-1 flex-col [html:has(&)]:[scrollbar-gutter:stable]",
        // Breathing room where the hidden empty bar would be.
        !nav && !navActions && "max-md:pt-2",
      )}
    >
      <div
        ref={sentinelRef}
        aria-hidden
        className="pointer-events-none absolute top-0 h-px w-px"
      />
      <div
        className={cn(
          // Always a border, transparent at the top, so the bar never resizes.
          "sticky top-0 z-30 flex h-12 shrink-0 items-center gap-4 border-b bg-sidebar px-4 transition-colors md:h-14",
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
