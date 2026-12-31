"use client";

import { toast } from "@rallly/ui/sonner";
import { useRouter, useSearchParams } from "next/navigation";
import React from "react";
import {
  ListSelectionProvider,
  useListSelection,
} from "@/components/list-selection";
import { useSpace } from "@/features/space/client";
import { useTranslation } from "@/i18n/client";
import { CONTACTS_BULK_DELETE_MAX_IDS } from "./constants";
import type { ContactSelection } from "./schema";

type ContactsNavigation = {
  isNavigating: boolean;
  startNavigation: React.TransitionStartFunction;
  /** The groups the list is filtered by, as just picked. */
  groupIds: string[];
  setGroupIds: (groupIds: string[]) => void;
};

const ContactsNavigationContext =
  React.createContext<ContactsNavigation | null>(null);

/**
 * One transition for every navigation on the contacts page. The search sits
 * in the header and the pager under the list, with server components between
 * them, so they share it through context. While a navigation is pending the
 * pager is disabled: its links are built from the URL, which still holds the
 * old query.
 *
 * Also holds the list's selection, which outlives a page change and clears
 * when the search, groups or space changes.
 */
export function ContactsNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: space } = useSpace();
  const [isNavigating, startNavigation] = React.useTransition();
  // The URL only updates once the server render lands, so the menu and the
  // pills show the picked groups for the duration of the navigation.
  const [groupIds, setOptimisticGroupIds] = React.useOptimistic(
    searchParams.getAll("group"),
  );
  const setGroupIds = (next: string[]) => {
    const params = new URLSearchParams(searchParams);
    params.delete("group");
    for (const id of next) {
      params.append("group", id);
    }
    params.delete("page");
    startNavigation(() => {
      setOptimisticGroupIds(next);
      router.replace(`?${params}`, { scroll: false });
    });
  };

  return (
    <ContactsNavigationContext.Provider
      value={{ isNavigating, startNavigation, groupIds, setGroupIds }}
    >
      <ListSelectionProvider
        scope={JSON.stringify([
          space.id,
          searchParams.get("q"),
          searchParams.getAll("group"),
        ])}
      >
        {children}
      </ListSelectionProvider>
    </ContactsNavigationContext.Provider>
  );
}

export function useContactsNavigation() {
  const context = React.useContext(ContactsNavigationContext);
  if (!context) {
    throw new Error(
      "useContactsNavigation must be used within ContactsNavigationProvider",
    );
  }
  return context;
}

/**
 * Turns what is ticked into what a bulk action needs. The search, groups,
 * time and sharing come from the server read behind the list, never from the URL, which
 * can be ahead of the list on screen. Null, with a toast, when too many
 * contacts are ticked one by one.
 */
export function useGetContactSelection({
  query,
  groupIds,
  asOf,
  shared,
}: {
  query?: string;
  groupIds?: string[];
  asOf: Date;
  shared: boolean;
}) {
  const { t } = useTranslation();
  const { selection } = useListSelection();

  return () => {
    const ids =
      selection.mode === "all" ? selection.excludedIds : selection.ids;
    if (ids.length > CONTACTS_BULK_DELETE_MAX_IDS) {
      toast.error(
        t("contactsDeleteTooMany", {
          defaultValue:
            "You can tick or untick up to {max, number} contacts at a time. Use a search with select all instead.",
          max: CONTACTS_BULK_DELETE_MAX_IDS,
        }),
      );
      return null;
    }
    return selection.mode === "all"
      ? ({
          ...selection,
          query,
          groupIds,
          asOf,
          shared,
        } satisfies ContactSelection)
      : selection;
  };
}
