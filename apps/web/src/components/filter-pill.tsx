"use client";

import { XIcon } from "lucide-react";
import type React from "react";

/** An active filter, with a button that removes it. Goes in a list. */
export function FilterPill({
  label,
  removeLabel,
  onRemove,
  children,
}: {
  label: React.ReactNode;
  removeLabel: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className="inline-flex h-9 items-center gap-1.5 rounded-full border border-input bg-background ps-4 pe-1.5 text-sm">
      <span className="text-muted-foreground">{label}:</span>
      {children}
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <XIcon className="size-4" />
      </button>
    </li>
  );
}
