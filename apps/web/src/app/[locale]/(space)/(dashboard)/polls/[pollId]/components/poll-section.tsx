import type React from "react";

/**
 * A section's heading above its content: title (with an optional count)
 * centred on the section's controls at the right, and optionally a line under
 * both saying what it holds.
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
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="px-1">
      {/* At least a button's height, so every title sits on the same line
          whether or not its section has controls. */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={id} className="min-w-0 font-medium text-base">
          {title}
          {count !== undefined ? (
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </h2>
        {action ? (
          <div className="flex flex-wrap items-center gap-2">{action}</div>
        ) : null}
      </div>
      {description ? (
        <p className="mt-1 text-muted-foreground text-sm">{description}</p>
      ) : null}
    </div>
  );
}

export function PollSectionEmpty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
