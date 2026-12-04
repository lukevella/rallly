import { cn } from "@rallly/ui";
import type * as React from "react";

/** The server value keeps its space, unseen under a skeleton, until the client value is ready */
export function PendingText({
  ready,
  className,
  children,
}: {
  ready: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={cn("relative", className)}>
      <span className={cn(!ready && "invisible")}>{children}</span>
      {ready ? null : (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 inset-y-[0.2em] animate-pulse rounded-sm bg-foreground/10"
        />
      )}
    </span>
  );
}
