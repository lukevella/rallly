import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { loadActiveSpace } from "@/features/space/loaders";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { CONTACTS_PAGE_SIZE } from "./constants";
import { listContacts } from "./data";
import { listContactGroups } from "./group/data";
import { canUseContacts } from "./utils";

/** The active space, or a 404 where contacts aren't offered. */
export const loadContactsSpace = cache(async () => {
  const space = await loadActiveSpace();

  if (!isFeatureEnabled("contacts") || !canUseContacts(space)) {
    notFound();
  }

  return space;
});

export const loadContacts = cache(
  async (
    query: string | undefined,
    page: number,
    groupIds: string[] | undefined,
  ) => {
    const space = await loadContactsSpace();
    const result = await listContacts({
      spaceId: space.id,
      query,
      groupIds,
      page,
      pageSize: CONTACTS_PAGE_SIZE,
    });
    return { ...result, spaceId: space.id };
  },
);

export const loadContactGroups = cache(async () => {
  const space = await loadContactsSpace();
  const groups = await listContactGroups({ spaceId: space.id });
  return { groups, spaceId: space.id };
});
