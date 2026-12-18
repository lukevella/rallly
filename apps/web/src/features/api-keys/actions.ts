"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";

import { isApiAccessEnabled } from "@/features/api-keys/data";
import { createApiKey, revokeApiKey } from "@/features/api-keys/mutations";
import {
  createApiKeySchema,
  revokeApiKeySchema,
} from "@/features/api-keys/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import { loadOptionalUser } from "@/features/user/loaders";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";

// The UI never offers these actions to users without API access, so a
// failed gate is unexpected here — throw for the global error handler.
async function requireApiAccess() {
  const user = await loadOptionalUser();

  if (!user) {
    throw new AppError({
      code: "UNAUTHORIZED",
      message: "You are not authenticated.",
    });
  }

  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "Space not found",
    });
  }

  if (!(await isApiAccessEnabled(user, space))) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "API access is not enabled for this user or space",
    });
  }

  return { user, space };
}

export const createApiKeyAction = authActionClient
  .metadata({ actionName: "create_api_key" })
  .inputSchema(createApiKeySchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireApiAccess();

    // The limit is an outcome the dialog explains, so it stays a value.
    const result = await runEffect(
      createApiKey({
        spaceId: space.id,
        name: parsedInput.name,
      }).pipe(
        Effect.map(({ apiKey }) => ({ ok: true, apiKey }) as const),
        Effect.catchTag("ApiKeyLimitReachedError", () =>
          Effect.succeed({
            ok: false,
            reason: "max_api_keys_exceeded",
          } as const),
        ),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "developer:api_key_create",
        groups: {
          space: space.id,
        },
      });
    }

    refresh();

    return result;
  });

export const revokeApiKeyAction = authActionClient
  .metadata({ actionName: "revoke_api_key" })
  .inputSchema(revokeApiKeySchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireApiAccess();

    // The settings page only lists the space's own active keys, so each of
    // these is a stale page or a forged id: all go to the error handler.
    await runEffect(
      revokeApiKey({ spaceId: space.id, id: parsedInput.id }).pipe(
        Effect.catchTags({
          ApiKeyNotFoundError: () =>
            Effect.fail(
              new AppError({ code: "NOT_FOUND", message: "API key not found" }),
            ),
          ApiKeyForbiddenError: () =>
            Effect.fail(
              new AppError({
                code: "FORBIDDEN",
                message: "You do not have permission to revoke this API key",
              }),
            ),
          ApiKeyAlreadyRevokedError: () =>
            Effect.fail(
              new AppError({
                code: "FORBIDDEN",
                message: "API key is already revoked",
              }),
            ),
        }),
      ),
    );

    track(ctx.user, {
      event: "developer:api_key_revoke",
      groups: {
        space: space.id,
      },
    });

    refresh();
  });
