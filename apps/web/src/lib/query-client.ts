import type { QueryClient } from "@tanstack/react-query";

// The browser's one QueryClient, created by `QueryProvider`. Held here so
// sign-out can drop it without the provider having to watch for sign-out:
// cached responses carry data the next person at this browser must not
// see (host-only notes, un-hidden participants, response edit links).
let browserQueryClient: QueryClient | undefined;

export function registerBrowserQueryClient(client: QueryClient) {
  if (typeof window !== "undefined") {
    browserQueryClient = client;
  }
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
