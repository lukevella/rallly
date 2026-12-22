"use client";

import React from "react";

/**
 * Tells an awaited handler whether the dialog it started from is still the
 * one on screen. Call `begin()` before the await; after it, `isCurrent()` is
 * false if the dialog closed and opened again meanwhile, so the handler
 * leaves the new one alone (closing it would drop what was typed there).
 */
export function useOpenSession(open: boolean) {
  const session = React.useRef(0);
  const wasOpen = React.useRef(open);

  React.useEffect(() => {
    if (open && !wasOpen.current) {
      session.current++;
    }
    wasOpen.current = open;
  }, [open]);

  return React.useCallback(() => {
    const started = session.current;
    return { isCurrent: () => session.current === started };
  }, []);
}
