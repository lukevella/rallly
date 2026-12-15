"use client";

import { SearchInput } from "@/components/search-input";
import { useTranslation } from "@/i18n/client";

export function ContactGroupsSearch() {
  const { t } = useTranslation();
  return (
    <SearchInput
      className="w-auto min-w-40 flex-1"
      placeholder={t("searchContactGroupsPlaceholder", {
        defaultValue: "Search groups by name...",
      })}
    />
  );
}
