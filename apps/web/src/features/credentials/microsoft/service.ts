import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import { env } from "@/env";
import type { CredentialsInfo } from "@/features/credentials/data";
import { saveRefreshedTokens } from "@/features/credentials/mutations";
import { isAccessTokenFresh } from "@/features/credentials/utils";
import type { Database } from "@/lib/effect/db";
import { MicrosoftOAuthClient } from "@/lib/oauth/providers/microsoft";
import { hasMicrosoftScopes } from "./utils";

const TOKEN_REQUEST_TIMEOUT_MS = 5_000;

/** Microsoft gave no new access token; `cause` is the error as it was thrown. */
export class MicrosoftAuthError extends Data.TaggedError("MicrosoftAuthError")<{
  cause: unknown;
}> {}

/**
 * Signs in to Microsoft with a user's credential. Outlook and Teams share one
 * credential per account, but an access token covers only the scopes it was
 * asked for. A token that expired or was made for the other one is replaced,
 * and the new one is saved.
 */
export class MicrosoftAuth extends Context.Service<
  MicrosoftAuth,
  {
    getAccessToken(params: {
      credential: CredentialsInfo;
      scopes: string[];
      /** The tenant, or one of Microsoft's shared names such as `common`. */
      authority: string;
    }): Effect.Effect<string, MicrosoftAuthError, Database>;
  }
>()("rallly/credentials/MicrosoftAuth") {
  static readonly layer = Layer.succeed(
    MicrosoftAuth,
    MicrosoftAuth.of({
      getAccessToken: Effect.fn("MicrosoftAuth.getAccessToken")(function* ({
        credential,
        scopes,
        authority,
      }) {
        const { accessToken, refreshToken } = credential.secret;
        const isUsable =
          isAccessTokenFresh(credential) &&
          hasMicrosoftScopes(credential.secret.scopes, scopes);
        if (isUsable || !refreshToken) {
          return accessToken;
        }

        const tokens = yield* Effect.tryPromise({
          try: async () => {
            if (!env.MICROSOFT_CLIENT_ID || !env.MICROSOFT_CLIENT_SECRET) {
              throw new Error("Microsoft is not configured");
            }
            return await new MicrosoftOAuthClient({
              tenant: authority,
              clientId: env.MICROSOFT_CLIENT_ID,
              clientSecret: env.MICROSOFT_CLIENT_SECRET,
              scopes,
            }).refreshAccessToken(refreshToken);
          },
          catch: (cause) => new MicrosoftAuthError({ cause }),
        }).pipe(
          Effect.timeoutOrElse({
            duration: TOKEN_REQUEST_TIMEOUT_MS,
            orElse: () =>
              Effect.fail(
                new MicrosoftAuthError({
                  cause: new Error("Microsoft token request timed out"),
                }),
              ),
          }),
        );
        yield* saveRefreshedTokens({ credential, tokens });
        return tokens.accessToken;
      }),
    }),
  );
}
