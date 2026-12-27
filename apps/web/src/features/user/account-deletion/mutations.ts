import "server-only";

import { Effect } from "effect";
import { query } from "@/lib/effect/db";

// deletedAt is not a Better-Auth field and is never part of the session
// snapshot, so a plain Prisma write is safe here — no internalAdapter needed.
export const cancelAccountDeletion = Effect.fn(
  "accountDeletion.cancelAccountDeletion",
)(function* ({ userId }: { userId: string }) {
  yield* query((db) =>
    db.user.update({
      where: { id: userId },
      data: { deletedAt: null },
    }),
  );
});
