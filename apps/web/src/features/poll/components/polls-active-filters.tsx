"use client";

import { FilterPill } from "@/components/filter-pill";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { Trans, useTranslation } from "@/i18n/client";
import type { PollStatus } from "../schema";
import { PollStatusLabel } from "./poll-status-label";

export type PollsStatusFilter = Exclude<PollStatus, "canceled"> | "all";

/**
 * A pill per active filter, each with its own way to clear it. Clearing the
 * status shows every poll, so the default, open, gets a pill too.
 */
export function PollsActiveFilters({
  status,
  onStatusClear,
  member,
  isUnassigned,
  onMemberClear,
}: {
  status: PollsStatusFilter;
  onStatusClear: () => void;
  member?: { name: string; image?: string };
  /** Shows only the polls nobody is assigned to. */
  isUnassigned: boolean;
  onMemberClear: () => void;
}) {
  const { t } = useTranslation();

  if (status === "all" && !member && !isUnassigned) {
    return null;
  }

  return (
    <ul
      aria-label={t("pollsActiveFilters", { defaultValue: "Active filters" })}
      className="flex flex-wrap gap-2 px-4 pb-3"
    >
      {status === "all" ? null : (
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
      {member || isUnassigned ? (
        <FilterPill
          label={<Trans i18nKey="pollsFilterCreatedBy" defaults="Created by" />}
          removeLabel={t("pollsRemoveCreatedByFilter", {
            defaultValue: "Remove created by filter",
          })}
          onRemove={onMemberClear}
        >
          {member ? (
            <>
              <OptimizedAvatarImage
                size="sm"
                name={member.name}
                src={member.image}
              />
              <span>{member.name}</span>
            </>
          ) : (
            <Trans i18nKey="unassigned" defaults="Unassigned" />
          )}
        </FilterPill>
      ) : null}
    </ul>
  );
}
