import "server-only";

import { cache } from "react";
import { loadActiveSpace } from "@/features/space/loaders";
import { loadUser } from "@/features/user/loaders";
import { CONTACTS_PAGE_SIZE } from "./constants";
import { createContactScope, listContacts } from "./data";
import { listContactGroups } from "./group/data";

/** The signed-in user's contacts in their active space. */
export const loadContactScope = cache(async () => {
  const [space, user] = await Promise.all([loadActiveSpace(), loadUser()]);
  return createContactScope({ space, userId: user.id });
});

export const loadContacts = cache(
  async (
    query: string | undefined,
    page: number,
    groupIds: string[] | undefined,
  ) => {
    const scope = await loadContactScope();
    const result = await listContacts({
      scope,
      query,
      groupIds,
      page,
      pageSize: CONTACTS_PAGE_SIZE,
    });
    return { ...result, spaceId: scope.spaceId };
  },
);

export const loadContactGroups = cache(async () => {
  const scope = await loadContactScope();
  const groups = await listContactGroups({ scope });
  return { groups, spaceId: scope.spaceId };
});
