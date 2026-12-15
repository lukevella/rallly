"use client";

import { cn } from "@rallly/ui";
import type React from "react";
import { Link } from "@/components/link";

/** A tab under the page title that is its own page. */
export function PageNavTab({
  href,
  current,
  onNavigate,
  children,
}: {
  href: string;
  current: boolean;
  onNavigate: (href: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onNavigate={(e) => {
        e.preventDefault();
        onNavigate(href);
      }}
      aria-current={current ? "page" : undefined}
      className={cn(
        "-mb-px flex items-center border-b-2 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        current
          ? "border-foreground text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
