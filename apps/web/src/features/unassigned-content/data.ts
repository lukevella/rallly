import "server-only";

import { prisma } from "@rallly/database";

/** What the email about a space's unassigned content says, and to whom. */
export async function getUnassignedContentNotice({
  spaceId,
}: {
  spaceId: string;
}) {
  const [space, pollCount, eventCount] = await Promise.all([
    prisma.space.findUnique({
      where: { id: spaceId },
      select: {
        name: true,
        owner: {
          select: { email: true, locale: true, banned: true, deletedAt: true },
        },
      },
    }),
    prisma.poll.count({ where: { spaceId, userId: null, deleted: false } }),
    prisma.scheduledEvent.count({
      where: { spaceId, userId: null, deletedAt: null },
    }),
  ]);
  return space && { ...space, pollCount, eventCount };
}
