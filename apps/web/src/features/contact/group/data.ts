import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { ContactGroupDTO } from "./types";

export async function listContactGroups({
  spaceId,
}: {
  spaceId: AuthorizedSpaceId;
}) {
  const groups = await prisma.contactGroup.findMany({
    where: { spaceId },
    select: {
      id: true,
      name: true,
      _count: { select: { members: true } },
    },
    orderBy: { name: "asc" },
  });
  return groups.map(({ _count, ...group }) => ({
    ...group,
    contactCount: _count.members,
  })) satisfies ContactGroupDTO[];
}
