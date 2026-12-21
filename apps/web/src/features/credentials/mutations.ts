import "server-only";

import { encrypt } from "@rallly/utils/encryption";
import { Effect } from "effect";
import { env } from "@/env";
import { Database, fromPrisma } from "@/lib/effect/db";
import type { OAuthTokens } from "@/lib/oauth/types";

function tokenFields(tokens: OAuthTokens) {
  return {
    secret: encrypt(JSON.stringify(tokens), env.SECRET_PASSWORD),
    scopes: tokens.scopes,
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
  const { client: db } = yield* Database;

  // check if we already have credentials for this provider/account
  const credential = yield* fromPrisma(() =>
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
    return yield* fromPrisma(() =>
      db.credential.update({
        where: { id: credential.id },
        data: tokenFields(tokens),
      }),
    );
  }

  return yield* fromPrisma(() =>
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
  const { client: db } = yield* Database;

  return yield* fromPrisma(() =>
    db.credential.update({
      where: { id },
      data: tokenFields(tokens),
    }),
  );
});
