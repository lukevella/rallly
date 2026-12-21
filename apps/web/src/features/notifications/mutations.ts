import "server-only";

import { Prisma } from "@rallly/database";
import { Effect } from "effect";
import { env } from "@/env";
import { Database, fromPrisma } from "@/lib/effect/db";

import { defaultNotificationPreferences } from "./constants";
import type { ActivityEventType } from "./schema";
import { parseUnsubscribeToken } from "./utils";

export const updateNotificationPreference = Effect.fn(
  "notifications.updateNotificationPreference",
)(function* ({
  userId,
  eventType,
  enabled,
}: {
  userId: string;
  eventType: ActivityEventType;
  enabled: boolean;
}) {
  const { client: db } = yield* Database;

  const patch = JSON.stringify({ [eventType]: enabled });

  // The merge happens in the database (jsonb ||) so concurrent toggles of
  // different keys can't clobber each other the way a read-merge-replace
  // upsert would.
  const mergeIntoExistingRow = fromPrisma(
    () => db.$executeRaw`
      UPDATE user_notification_preferences
      SET prefs = prefs || ${patch}::jsonb, updated_at = now()
      WHERE user_id = ${userId}
    `,
  );

  if ((yield* mergeIntoExistingRow) > 0) {
    return;
  }

  // No row yet — create through Prisma for the client-generated cuid. A
  // concurrent create surfaces as P2002 and falls back to the atomic merge.
  yield* fromPrisma(() =>
    db.userNotificationPreferences.create({
      data: {
        userId,
        prefs: { ...defaultNotificationPreferences, [eventType]: enabled },
      },
    }),
  ).pipe(
    Effect.asVoid,
    Effect.catchIf(
      (error) =>
        error.cause instanceof Prisma.PrismaClientKnownRequestError &&
        error.cause.code === "P2002",
      () => Effect.asVoid(mergeIntoExistingRow),
    ),
  );
});

/**
 * Mutes whatever a signed unsubscribe token points at. The token is the
 * credential (there is no session on either caller: the one-click POST from a
 * mail client or the confirmation page), so it is verified here rather than
 * in an action gate.
 *
 * A bad token or a missing target is an outcome both callers render (a 400,
 * the confirmation page's message), so it is returned, not failed.
 */
export const unsubscribeWithToken = Effect.fn(
  "notifications.unsubscribeWithToken",
)(function* ({ token }: { token: string }) {
  const { client: db } = yield* Database;

  const target = parseUnsubscribeToken({
    token,
    secret: env.SECRET_PASSWORD,
  });

  if (!target) {
    return { ok: false as const, reason: "invalidToken" as const };
  }

  switch (target.kind) {
    case "poll": {
      // The same row write as the poll feature's setPollMuted, kept here so
      // notifications never imports poll: poll depends on this feature for
      // recipients and tokens, and features must not import each other in
      // both directions.
      const { count } = yield* fromPrisma(() =>
        db.poll.updateMany({
          where: {
            id: target.pollId,
            userId: target.userId,
            deletedAt: null,
          },
          data: { muted: true },
        }),
      );
      if (count === 0) {
        return { ok: false as const, reason: "notFound" as const };
      }
      return { ok: true as const, target };
    }
  }
});
