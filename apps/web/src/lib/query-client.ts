import type { QueryClient } from "@tanstack/react-query";

// The browser's QueryClient while `QueryProvider` is mounted (space routes
// only). Held here so code that must not load React Query can still reach
// it: sign-out drops its cache, because cached responses carry data the
// next person at this browser must not see (host-only notes, un-hidden
// participants, response edit links), and a server action refreshes the
// tRPC queries it names.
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

// The client queries a write can name, as tRPC paths. A router path covers
// every query under it. Add an entry when a component starts to use a new one.
export type ClientQuery =
  | "eventTypes"
  | "polls.invites"
  | "polls.invites.suggestions"
  | "search";

/**
 * Marks the named queries stale and refetches those on screen. Never name a
 * query for a resource the write removed: its refetch fails with NOT_FOUND.
 */
export function invalidateBrowserQueries(queries: readonly ClientQuery[]) {
  for (const query of queries) {
    // tRPC keeps the path, split, as the first element of its query keys
    void browserQueryClient?.invalidateQueries({
      queryKey: [query.split(".")],
    });
  }
}
