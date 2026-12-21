import "server-only";

import { subject } from "@casl/ability";
import { Clock, Data, Effect } from "effect";
import { defineAbilityForApiKeys } from "@/features/api-keys/ability";
import { generateApiKey } from "@/features/api-keys/utils";
import { Database, fromPrisma } from "@/lib/effect/db";
import { MAX_ACTIVE_API_KEYS_PER_SPACE } from "./schema";

/** The space already has `MAX_ACTIVE_API_KEYS_PER_SPACE` active keys. */
export class ApiKeyLimitReachedError extends Data.TaggedError(
  "ApiKeyLimitReachedError",
) {}

/** No key has this id: deleted elsewhere, or never existed. */
export class ApiKeyNotFoundError extends Data.TaggedError(
  "ApiKeyNotFoundError",
) {}

/** The key belongs to a space other than the caller's. */
export class ApiKeyForbiddenError extends Data.TaggedError(
  "ApiKeyForbiddenError",
) {}

/** The key was revoked before this call, or by a concurrent one. */
export class ApiKeyAlreadyRevokedError extends Data.TaggedError(
  "ApiKeyAlreadyRevokedError",
) {}

export const createApiKey = Effect.fn("apiKeys.createApiKey")(function* ({
  spaceId,
  name,
}: {
  spaceId: string;
  name: string;
}) {
  const { client: db } = yield* Database;

  const now = new Date(yield* Clock.currentTimeMillis);
  const activeCount = yield* fromPrisma(() =>
    db.spaceApiKey.count({
      where: {
        spaceId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    }),
  );

  if (activeCount >= MAX_ACTIVE_API_KEYS_PER_SPACE) {
    return yield* new ApiKeyLimitReachedError();
  }

  const { apiKey, prefix, hashedKey } = yield* Effect.promise(() =>
    generateApiKey(),
  );

  yield* fromPrisma(() =>
    db.spaceApiKey.create({
      data: {
        spaceId,
        name,
        prefix,
        hashedKey,
      },
    }),
  );

  return { apiKey };
});

export const revokeApiKey = Effect.fn("apiKeys.revokeApiKey")(function* ({
  spaceId,
  id,
}: {
  spaceId: string;
  id: string;
}) {
  const { client: db } = yield* Database;

  const apiKey = yield* fromPrisma(() =>
    db.spaceApiKey.findUnique({
      where: { id },
      select: { spaceId: true, revokedAt: true },
    }),
  );

  if (!apiKey) {
    return yield* new ApiKeyNotFoundError();
  }

  const ability = defineAbilityForApiKeys({ spaceId });

  if (ability.cannot("revoke", subject("ApiKey", apiKey))) {
    return yield* new ApiKeyForbiddenError();
  }

  if (apiKey.revokedAt) {
    return yield* new ApiKeyAlreadyRevokedError();
  }

  // Guard on revokedAt so a concurrent revoke can't have both requests report
  // success (and emit duplicate lifecycle events). The loser updates 0 rows.
  const now = new Date(yield* Clock.currentTimeMillis);
  const { count } = yield* fromPrisma(() =>
    db.spaceApiKey.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: now },
    }),
  );

  if (count === 0) {
    return yield* new ApiKeyAlreadyRevokedError();
  }
});
