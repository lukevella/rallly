import "server-only";

import { prisma } from "@rallly/database";

/** Polls with an event this user created that wasn't canceled. */
export async function countFinalizedPolls(userId: string) {
  return prisma.poll.count({
    where: { events: { some: { userId, status: { not: "canceled" } } } },
  });
}

/** What the review request email needs to know about its recipient. */
export async function getReviewRequestRecipient(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      name: true,
      locale: true,
      banned: true,
      deletedAt: true,
    },
  });
}
