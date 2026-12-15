"use client";

import { SearchInput } from "@/components/search-input";
import { useTranslation } from "@/i18n/client";
import { useContactsNavigation } from "../client";

export function ContactsSearch() {
  const { t } = useTranslation();
  const { startNavigation, groupIds } = useContactsNavigation();
  return (
    <SearchInput
      className="w-auto min-w-0 flex-1 sm:min-w-48"
      placeholder={t("searchContactsPlaceholder", {
        defaultValue: "Search contacts by name or email...",
      })}
      startTransition={startNavigation}
      filters={{ group: groupIds }}
    />
  );
}
