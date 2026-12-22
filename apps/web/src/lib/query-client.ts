import type { QueryClient } from "@tanstack/react-query";

// The browser's QueryClient while `QueryProvider` is mounted (space routes
// only). Held here so code that must not load React Query can still reach
// it: sign-out drops its cache, because cached responses carry data the
// next person at this browser must not see (host-only notes, un-hidden
// participants, response edit links), and a server action refreshes the
// tRPC queries it may have changed.
let browserQueryClient: QueryClient | undefined;

export function registerBrowserQueryClient(client: QueryClient) {
  browserQueryClient = client;
  return () => {
    if (browserQueryClient === client) {
      browserQueryClient = undefined;
    }
  };
}

export function clearBrowserQueryCache() {
  browserQueryClient?.clear();
}

// For callers that change data outside React Query, such as a server action
// run with `useAction`. Marks every cached query stale so the next read
// refetches it (the command menu's poll index, for example).
export function invalidateBrowserQueries() {
  void browserQueryClient?.invalidateQueries();
}
