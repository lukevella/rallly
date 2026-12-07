"use client";

import { useSearchParams } from "next/navigation";
import React from "react";
import { ListSelectionProvider } from "@/components/list-selection";
import { useSpace } from "@/features/space/client";

type ContactsNavigation = {
  isNavigating: boolean;
  startNavigation: React.TransitionStartFunction;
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
 * when the search or space changes.
 */
export function ContactsNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const { data: space } = useSpace();
  const [isNavigating, startNavigation] = React.useTransition();
  const value = React.useMemo(
    () => ({ isNavigating, startNavigation }),
    [isNavigating],
  );

  return (
    <ContactsNavigationContext.Provider value={value}>
      <ListSelectionProvider
        scope={JSON.stringify([space.id, searchParams.get("q")])}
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
