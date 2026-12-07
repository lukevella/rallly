"use client";

import { useRouter, useSearchParams } from "next/navigation";
import React from "react";
import { ListSelectionProvider } from "@/components/list-selection";
import { useSpace } from "@/features/space/client";
import type { ContactSourceFilter } from "./schema";
import { contactSourceFilterSchema } from "./schema";

type ContactsNavigation = {
  isNavigating: boolean;
  startNavigation: React.TransitionStartFunction;
  source: ContactSourceFilter;
  setSource: (source: ContactSourceFilter) => void;
};

const ContactsNavigationContext =
  React.createContext<ContactsNavigation | null>(null);

/**
 * One transition for every navigation on the contacts page. The search and
 * filters sit in the header and the pager under the list, with server
 * components between them, so they share it through context. While a
 * navigation is pending the pager is disabled: its links are built from the
 * URL, which still holds the old query. The source filter lives here too so
 * the filter menu and the active filter pills always agree.
 *
 * Also holds the list's selection, which outlives a page change and clears
 * when the search, filter or space changes.
 */
export function ContactsNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { data: space } = useSpace();
  const [isNavigating, startNavigation] = React.useTransition();
  // The URL only updates once the server render lands, so the picked source
  // shows for the duration of the navigation.
  const [source, setOptimisticSource] = React.useOptimistic(
    contactSourceFilterSchema.parse(searchParams.get("source") ?? undefined),
  );

  const value = React.useMemo(() => {
    const setSource = (next: ContactSourceFilter) => {
      const params = new URLSearchParams(searchParams);
      if (next === "all") {
        params.delete("source");
      } else {
        params.set("source", next);
      }
      params.delete("page");
      startNavigation(() => {
        setOptimisticSource(next);
        router.push(`?${params}`, { scroll: false });
      });
    };
    return { isNavigating, startNavigation, source, setSource };
  }, [isNavigating, source, searchParams, router, setOptimisticSource]);

  return (
    <ContactsNavigationContext.Provider value={value}>
      <ListSelectionProvider
        scope={JSON.stringify([
          space.id,
          searchParams.get("q"),
          searchParams.get("source"),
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
