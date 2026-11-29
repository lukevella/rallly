import type React from "react";

/** Stacks the sections, spaced well apart so each heading reads as a break. */
export function PollSections({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 flex flex-col gap-10">{children}</div>;
}

/**
 * A section's heading above its content: title (with an optional count) and
 * a line saying what it holds, with the section's controls on the right.
 */
export function PollSectionHeader({
  id,
  title,
  count,
  description,
  action,
}: {
  /** Labels the section through `aria-labelledby`. */
  id: string;
  title: React.ReactNode;
  count?: number;
  description: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-1">
      <div className="min-w-0">
        <h2 id={id} className="font-medium text-base">
          {title}
          {count !== undefined ? (
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </h2>
        <p className="mt-1 text-muted-foreground text-sm">{description}</p>
      </div>
      {action ? (
        <div className="flex flex-wrap items-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export function PollSectionEmpty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
