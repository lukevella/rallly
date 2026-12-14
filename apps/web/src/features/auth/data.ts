import "server-only";

import { prisma } from "@rallly/database";

/**
 * Whether the email belongs to a verified user with a password. Anything else,
 * including an unknown email, logs in by one-time code.
 */
export async function getLoginMethod(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      emailVerified: true,
      accounts: {
        select: {
          provider: true,
        },
      },
    },
  });

  if (
    user?.emailVerified &&
    user.accounts.some((account) => account.provider === "credential")
  ) {
    return { method: "credential" as const };
  }

  return { method: "email" as const };
}
