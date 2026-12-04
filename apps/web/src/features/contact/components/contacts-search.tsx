"use client";

import { SearchInput } from "@/components/search-input";
import { useTranslation } from "@/i18n/client";

export function ContactsSearch() {
  const { t } = useTranslation();
  return (
    <SearchInput
      className="w-auto min-w-0 flex-1 sm:min-w-48"
      placeholder={t("searchContactsPlaceholder", {
        defaultValue: "Search contacts by name or email...",
      })}
    />
  );
}
