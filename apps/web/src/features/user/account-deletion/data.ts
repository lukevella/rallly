import "server-only";

import { prisma } from "@rallly/database";

export async function findUsersScheduledForRemoval({
  cutoff,
  excludeUserIds,
  limit,
}: {
  cutoff: Date;
  excludeUserIds: string[];
  limit: number;
}) {
  return prisma.user.findMany({
    where: {
      deletedAt: { lt: cutoff },
      id: { notIn: excludeUserIds },
    },
    select: { id: true, email: true, customerId: true },
    take: limit,
  });
}

// Counts are limited to indexed columns. Vote and comment
// counts would scan participants/comments on an unindexed user_id, so the
// dialog mentions those without numbers.
export async function getAccountDeletionSummary({
  userId,
}: {
  userId: string;
}) {
  const [activePollCount, activeSubscriptionCount, otherSpaceCount] =
    await Promise.all([
      // Those deleted with the account: in its own spaces, or in none.
      prisma.poll.count({
        where: {
          deleted: false,
          status: "open",
          OR: [{ space: { ownerId: userId } }, { spaceId: null, userId }],
        },
      }),
      prisma.subscription.count({ where: { userId, active: true } }),
      prisma.spaceMember.count({
        where: { userId, space: { ownerId: { not: userId } } },
      }),
    ]);

  return {
    activePollCount,
    hasActiveSubscription: activeSubscriptionCount > 0,
    isInOtherSpaces: otherSpaceCount > 0,
  };
}
