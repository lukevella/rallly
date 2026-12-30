import "server-only";

import { createLogger } from "@rallly/logger";
import { encrypt } from "@rallly/utils/encryption";
import { Effect } from "effect";
import { env } from "@/env";
import type { CredentialsInfo } from "@/features/credentials/data";
import { query } from "@/lib/effect/db";
import type { OAuthTokens } from "@/lib/oauth/types";

const logger = createLogger("credentials");

/**
 * The secret keeps the scopes of the access token itself. `grantedScopes` is
 * what the user has allowed, which can be more.
 */
function tokenFields(tokens: OAuthTokens, grantedScopes = tokens.scopes) {
  return {
    secret: encrypt(JSON.stringify(tokens), env.SECRET_PASSWORD),
    scopes: grantedScopes,
    expiresAt: tokens.expiresAt,
  };
}

export const saveOAuthCredentials = Effect.fn(
  "credentials.saveOAuthCredentials",
)(function* ({
  userId,
  provider,
  providerAccountId,
  tokens,
}: {
  userId: string;
  provider: string;
  providerAccountId: string;
  tokens: OAuthTokens;
}) {
  // check if we already have credentials for this provider/account
  const credential = yield* query((db) =>
    db.credential.findUnique({
      where: {
        user_provider_account_unique: {
          userId,
          provider,
          providerAccountId,
        },
      },
    }),
  );

  if (credential) {
    // Outlook and Teams each ask Microsoft for their own scopes only, and a
    // new grant leaves the earlier one in place. Appended by the database, so
    // connecting both at once keeps both; that can repeat a scope, harmlessly.
    const grantedScopes =
      provider === "microsoft"
        ? {
            push: tokens.scopes.filter(
              (scope) => !credential.scopes.includes(scope),
            ),
          }
        : tokens.scopes;
    return yield* query((db) =>
      db.credential.update({
        where: { id: credential.id },
        data: { ...tokenFields(tokens), scopes: grantedScopes },
      }),
    );
  }

  return yield* query((db) =>
    db.credential.create({
      data: {
        type: "OAUTH",
        userId,
        provider,
        providerAccountId,
        ...tokenFields(tokens),
      },
    }),
  );
});

// A refresh replaces the tokens on a credential the caller already holds.
// Persisting by id keeps the write free of any further provider call, which
// matters for providers that revoke the old refresh token on rotation.
export const updateOAuthCredentialTokens = Effect.fn(
  "credentials.updateOAuthCredentialTokens",
)(function* ({ id, tokens }: { id: string; tokens: OAuthTokens }) {
  return yield* query((db) =>
    db.credential.update({
      where: { id },
      data: tokenFields(tokens),
    }),
  );
});

// The provider request waits for the save, and has a time limit of its own.
const TOKEN_SAVE_TIMEOUT_MS = 2_000;

/**
 * Saves refreshed tokens unless the credential changed since it was loaded: the
 * user may have connected again, with other permissions. Only for a provider
 * whose old refresh token stays valid, as the new tokens can be dropped. They
 * work without being saved, so a failed save is logged and the caller goes on.
 */
export const saveRefreshedTokens = Effect.fn("credentials.saveRefreshedTokens")(
  function* ({
    credential: { id, provider, updatedAt, scopes },
    tokens,
  }: {
    credential: CredentialsInfo;
    tokens: OAuthTokens;
  }) {
    const logNotSaved = (err: unknown) =>
      Effect.sync(() =>
        logger.error(
          { err, credentialId: id, provider },
          "Failed to save a refreshed token",
        ),
      );
    yield* query((db) =>
      db.credential.updateMany({
        where: { id, updatedAt },
        // A refresh does not change what the user granted.
        data: tokenFields(tokens, scopes),
      }),
    ).pipe(
      Effect.catchTag("DatabaseError", (error) => logNotSaved(error.cause)),
      Effect.timeoutOrElse({
        duration: TOKEN_SAVE_TIMEOUT_MS,
        orElse: () => logNotSaved(new Error("Saving the token timed out")),
      }),
    );
  },
);
