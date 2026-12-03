import { cn } from "@rallly/ui";
import type React from "react";

/**
 * Pulls a surface out to the screen edges below sm, so on a phone the page
 * gutter is the only horizontal padding and nothing is inset twice. Rows
 * inside pad with `--panel-inset`: the page gutter on a phone, so their text
 * lines up with the section headings, and 20px inside the card from sm.
 * Needs `--page-gutter` from `PollPageShell`.
 */
export const bleedClassName =
  "max-sm:-mx-(--page-gutter) max-sm:rounded-none max-sm:border-x-0 [--panel-inset:var(--page-gutter)] sm:[--panel-inset:1.25rem]";

/** The card surface, for elements that can't be a `PollPanel` (a list). */
export const panelClassName = cn(
  "rounded-xl border border-button-outline bg-card text-card-foreground dark:bg-foreground/[0.03]",
  bleedClassName,
);

/**
 * An `Alert` that bleeds like a panel, its icon on the gutter. `Alert` is
 * `w-full`, which would keep it a gutter short of the right edge.
 */
export const alertBleedClassName = cn(
  bleedClassName,
  "max-sm:w-auto max-sm:px-(--page-gutter)",
);

/** The card surface every section of a poll's pages sits on. */
export function PollPanel({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(panelClassName, className)}
      {...props}
    />
  );
}

/** A labelled region of a poll's page: a heading above its content. */
export function PollSection({
  id,
  className,
  children,
  ...header
}: React.ComponentProps<typeof PollSectionHeader> & {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("flex flex-col gap-4", className)}
    >
      <PollSectionHeader id={id} {...header} />
      {children}
    </section>
  );
}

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
    // Flush with the gutter on a phone, where panels bleed and their rows
    // pad by the gutter too; a hair in from the card edge from sm.
    <div className="sm:px-1">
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
