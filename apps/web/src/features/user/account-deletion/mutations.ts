import "server-only";

import { Clock, Effect } from "effect";
import { Database, fromPrisma } from "@/lib/effect/db";

// deletedAt is not a Better-Auth field and is never part of the session
// snapshot, so a plain Prisma write is safe here — no internalAdapter needed.
export const scheduleAccountDeletion = Effect.fn(
  "accountDeletion.scheduleAccountDeletion",
)(function* ({ userId }: { userId: string }) {
  const { client: db } = yield* Database;

  const deletedAt = new Date(yield* Clock.currentTimeMillis);

  yield* fromPrisma(() =>
    db.user.update({
      where: { id: userId },
      data: { deletedAt },
    }),
  );

  return deletedAt;
});

export const cancelAccountDeletion = Effect.fn(
  "accountDeletion.cancelAccountDeletion",
)(function* ({ userId }: { userId: string }) {
  const { client: db } = yield* Database;

  yield* fromPrisma(() =>
    db.user.update({
      where: { id: userId },
      data: { deletedAt: null },
    }),
  );
});
