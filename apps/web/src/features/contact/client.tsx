"use client";

import React from "react";

type ContactsNavigation = {
  isNavigating: boolean;
  startNavigation: React.TransitionStartFunction;
};

const ContactsNavigationContext =
  React.createContext<ContactsNavigation | null>(null);

/**
 * One transition for every navigation on the contacts page. The search sits
 * in the header and the pager under the list, with server components
 * between them, so they share it through context. While a search is
 * pending the pager is disabled: its links are built from the URL, which
 * still holds the old query.
 */
export function ContactsNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isNavigating, startNavigation] = React.useTransition();
  const value = React.useMemo(
    () => ({ isNavigating, startNavigation }),
    [isNavigating],
  );
  return (
    <ContactsNavigationContext.Provider value={value}>
      {children}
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
