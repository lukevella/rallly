"use client";

import { XIcon } from "lucide-react";
import type React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { Trans, useTranslation } from "@/i18n/client";
import type { PollStatus } from "../schema";
import { PollStatusLabel } from "./poll-status-label";

export type PollsStatusFilter = PollStatus | "all";

function FilterPill({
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

/**
 * A pill per active filter, each with its own way to clear it. Clearing the
 * status shows every poll, so the default, open, gets a pill too.
 */
export function PollsActiveFilters({
  status,
  onStatusClear,
  member,
  onMemberClear,
}: {
  status: PollsStatusFilter;
  onStatusClear: () => void;
  member?: { name: string; image?: string };
  onMemberClear: () => void;
}) {
  const { t } = useTranslation();

  if ((status === "all" || status === "canceled") && !member) {
    return null;
  }

  return (
    <ul
      aria-label={t("pollsActiveFilters", { defaultValue: "Active filters" })}
      className="flex flex-wrap gap-2 px-4 pb-3"
    >
      {status === "all" || status === "canceled" ? null : (
        <FilterPill
          label={<Trans i18nKey="pollsFilterStatus" defaults="Status" />}
          removeLabel={t("pollsRemoveStatusFilter", {
            defaultValue: "Remove status filter",
          })}
          onRemove={onStatusClear}
        >
          <PollStatusLabel status={status} />
        </FilterPill>
      )}
      {member ? (
        <FilterPill
          label={<Trans i18nKey="pollsFilterCreatedBy" defaults="Created by" />}
          removeLabel={t("pollsRemoveCreatedByFilter", {
            defaultValue: "Remove created by filter",
          })}
          onRemove={onMemberClear}
        >
          <OptimizedAvatarImage
            size="sm"
            name={member.name}
            src={member.image}
          />
          <span>{member.name}</span>
        </FilterPill>
      ) : null}
    </ul>
  );
}
