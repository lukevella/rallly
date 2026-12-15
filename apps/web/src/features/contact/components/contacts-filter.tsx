"use client";

import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { ListFilterIcon } from "lucide-react";
import { FilterPill } from "@/components/filter-pill";
import { Trans, useTranslation } from "@/i18n/client";
import { useContactsNavigation } from "../client";
import type { ContactGroupDTO } from "../group/types";

/** Filters the contacts list by one or more groups. */
export function ContactsFilterMenu({ groups }: { groups: ContactGroupDTO[] }) {
  const { t } = useTranslation();
  const { groupIds, setGroupIds } = useContactsNavigation();

  if (groups.length === 0) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            aria-label={t("contactsFilter", { defaultValue: "Filter" })}
          />
        }
      >
        <ListFilterIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Trans i18nKey="contactsFilterGroup" defaults="Group" />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-(--available-height) min-w-48 max-w-72 overflow-y-auto">
            {groups.map(({ id, name, contactCount }) => (
              <DropdownMenuCheckboxItem
                key={id}
                checked={groupIds.includes(id)}
                onCheckedChange={(checked) =>
                  setGroupIds(
                    checked
                      ? [...groupIds, id]
                      : groupIds.filter((other) => other !== id),
                  )
                }
              >
                <span className="truncate">{name}</span>
                <span className="ml-auto text-muted-foreground tabular-nums">
                  {contactCount}
                </span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A pill per group the list is filtered by. */
export function ContactsActiveFilters({
  groups,
}: {
  groups: ContactGroupDTO[];
}) {
  const { t } = useTranslation();
  const { groupIds, setGroupIds } = useContactsNavigation();
  const active = groups.filter(({ id }) => groupIds.includes(id));

  if (active.length === 0) {
    return null;
  }

  return (
    <ul
      aria-label={t("contactsActiveFilters", {
        defaultValue: "Active filters",
      })}
      className="flex flex-wrap gap-2 px-4 pb-3"
    >
      {active.map(({ id, name }) => (
        <FilterPill
          key={id}
          label={<Trans i18nKey="contactsFilterGroup" defaults="Group" />}
          removeLabel={t("contactsRemoveGroupFilter", {
            defaultValue: "Remove {group} filter",
            group: name,
          })}
          onRemove={() => setGroupIds(groupIds.filter((other) => other !== id))}
        >
          <span className="max-w-48 truncate">{name}</span>
        </FilterPill>
      ))}
    </ul>
  );
}
