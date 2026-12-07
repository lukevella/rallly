import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { loadActiveSpace } from "@/features/space/loaders";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { CONTACTS_PAGE_SIZE } from "./constants";
import { listContacts } from "./data";
import type { ContactSourceFilter } from "./schema";
import { canUseContacts } from "./utils";

/** The active space, or a 404 where contacts aren't offered. */
export const loadContactsSpace = cache(async () => {
  const space = await loadActiveSpace();

  if (!isFeatureEnabled("contacts") || !canUseContacts(space)) {
    notFound();
  }

  return space;
});

// Positional, not an options object: cache() matches arguments by identity,
// so an object literal would miss on every call.
export const loadContacts = cache(
  async (
    query: string | undefined,
    source: ContactSourceFilter,
    page: number,
  ) => {
    const space = await loadContactsSpace();
    const result = await listContacts({
      spaceId: space.id,
      query,
      source: source === "all" ? undefined : source,
      page,
      pageSize: CONTACTS_PAGE_SIZE,
    });
    return { ...result, spaceId: space.id };
  },
);
