"use client";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import React from "react";
import { useErrorToast } from "@/lib/errors/error-toast";
import { registerBrowserQueryClient } from "@/lib/query-client";

// The part of a tRPC error this file reads. Matched by name because importing
// the class would put the tRPC client in the bundle of every public page.
type TRPCRequestError = Error & {
  data?: { code: string; appError?: string | null } | null;
};

function isTRPCRequestError(error: Error): error is TRPCRequestError {
  return error.name === "TRPCClientError";
}

// A request cancelled on unmount or navigation surfaces as an aborted tRPC
// request with no server response. Nothing broke, so it must not raise a
// "Unable to reach the server" toast.
function isAbortError(error: TRPCRequestError) {
  return (
    error.cause instanceof DOMException && error.cause.name === "AbortError"
  );
}

/**
 * The query client for tRPC, with its error toasts. Mounted with
 * `TRPCProvider` by the space routes, the only routes that use tRPC. Server
 * actions do not use it: they go through `useSafeAction`.
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const { showErrorToast, showNetworkErrorToast } = useErrorToast();
  const [queryClient] = React.useState(() => {
    function handleTRPCError(error: TRPCRequestError) {
      // A cancelled request is not a failure — never warn about connectivity
      if (isAbortError(error)) {
        return;
      }

      // Missing error data means no usable server response: the request
      // failed in transit or the response was not a tRPC error envelope
      // (e.g. an HTML error page from a proxy)
      if (!error.data) {
        showNetworkErrorToast();
        return;
      }

      showErrorToast(
        error.data.appError === "INVALID_SESSION" ||
          error.data.appError === "CONFERENCING_NOT_CONNECTED" ||
          error.data.appError === "CONFERENCING_MISSING_PERMISSION" ||
          error.data.appError === "CONFERENCING_CANNOT_HOST" ||
          error.data.appError === "CONFERENCING_FAILED"
          ? error.data.appError
          : error.data.code,
      );
    }

    function handleError(error: Error) {
      if (isTRPCRequestError(error)) {
        handleTRPCError(error);
      }
    }

    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: 1000 * 60,
        },
      },
      queryCache: new QueryCache({ onError: handleError }),
      mutationCache: new MutationCache({
        onError: handleError,
        onSuccess: () => {
          // Blanket invalidation after every write, so a client query never
          // shows stale data
          void client.invalidateQueries();
        },
      }),
    });
    return client;
  });
  // Sign-out refreshes the router but keeps this provider mounted, so
  // signOut() clears the cache through this registration; server actions
  // refetch the queries through it too (useSafeAction).
  React.useEffect(() => registerBrowserQueryClient(queryClient), [queryClient]);
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
