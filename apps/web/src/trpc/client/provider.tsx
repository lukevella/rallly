"use client";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { useQueryClient } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import React from "react";
import superjson from "superjson";
import { trpc } from "../client";

/**
 * Adds tRPC to the query client from `QueryProvider`. Mount it only in the
 * layouts of routes that use tRPC, so other pages do not download it.
 */
export function TRPCProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [trpcClient] = React.useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          url: absoluteUrl("/api/trpc"),
          transformer: superjson,
        }),
      ],
    }),
  );

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      {children}
    </trpc.Provider>
  );
}
