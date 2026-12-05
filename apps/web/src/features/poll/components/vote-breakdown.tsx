"use client";

import { cn } from "@rallly/ui";
import type React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import type { VoteType } from "@/features/poll/constants";
import { Trans } from "@/i18n/client";
import { OptionDateHeader } from "./option-date";
import { VoteBar } from "./vote-bar";

/** A person in the breakdown. No `vote` means they haven't answered. */
export type VoteBreakdownEntry = {
  id: string;
  name: string;
  image?: string | null;
  vote?: VoteType;
  /** Shown after the name. */
  badge?: React.ReactNode;
};

/**
 * One option's date over who answered what, as the body of a popover.
 * Entries are listed in the order given: yes, if need be, no, then no answer.
 */
export function VoteBreakdown({
  option,
  floating,
  entries,
  footer,
}: {
  option: { startTime: Date; duration: number };
  floating: boolean;
  entries: VoteBreakdownEntry[];
  /** Under the list, such as a button to pick the date. */
  footer?: React.ReactNode;
}) {
  return (
    <>
      <div className="flex shrink-0 flex-col gap-3 p-3">
        <OptionDateHeader option={option} floating={floating} />
        {/* Not until someone has answered this option: an empty bar would
            read as everyone saying no. */}
        {entries.some((entry) => entry.vote) ? (
          <VoteBar
            yes={entries.filter((entry) => entry.vote === "yes").length}
            ifNeedBe={
              entries.filter((entry) => entry.vote === "ifNeedBe").length
            }
            total={entries.length}
          />
        ) : null}
      </div>
      {/* Nothing to break down until someone has responded. */}
      {entries.length > 0 ? (
        // Scrolls on its own, so a long list keeps the header in view.
        <div className="flex max-h-72 flex-col gap-3 overflow-y-auto overscroll-contain border-popover-border border-t px-3 py-2.5">
          <VoteBreakdownList entries={entries} />
        </div>
      ) : null}
      {footer ? (
        <div className="flex shrink-0 justify-end border-popover-border border-t bg-card px-3 py-2.5">
          {footer}
        </div>
      ) : null}
    </>
  );
}

/** People with their answer as a dot on the avatar. */
export function VoteBreakdownList({
  entries,
}: {
  entries: VoteBreakdownEntry[];
}) {
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {entries.map((entry) => (
        <li key={entry.id} className="flex min-w-0 items-center gap-2.5">
          {/* The answer as a coloured dot on the avatar, named for screen readers. */}
          <span className="relative shrink-0">
            <OptimizedAvatarImage
              size="sm"
              name={entry.name}
              src={entry.image ?? undefined}
            />
            <VoteDot type={entry.vote} />
          </span>
          <span className="truncate text-foreground">{entry.name}</span>
          {entry.badge}
        </li>
      ))}
    </ul>
  );
}

const voteDotColor: Record<VoteType, string> = {
  yes: "bg-green-500",
  ifNeedBe: "bg-amber-400",
  no: "bg-gray-400",
};

/** A vote as a dot on an avatar's corner; hollow when there is no answer. */
function VoteDot({ type }: { type?: VoteType }) {
  return (
    <span
      className={cn(
        "absolute right-0 bottom-0 size-2 rounded-full ring-2 ring-popover",
        type
          ? voteDotColor[type]
          : "bg-popover shadow-[inset_0_0_0_1.5px_var(--color-gray-400)]",
      )}
    >
      <span className="sr-only">
        {type === "yes" ? (
          <Trans i18nKey="yes" defaults="Yes" />
        ) : type === "ifNeedBe" ? (
          <Trans i18nKey="ifNeedBe" defaults="If need be" />
        ) : type === "no" ? (
          <Trans i18nKey="no" defaults="No" />
        ) : (
          <Trans i18nKey="pending" defaults="Pending" />
        )}
      </span>
    </span>
  );
}
