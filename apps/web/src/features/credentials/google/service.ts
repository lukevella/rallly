import "server-only";

import { auth } from "@googleapis/oauth2";
import { Context, Data, Effect, Layer } from "effect";
import { env } from "@/env";
import type { CredentialsInfo } from "@/features/credentials/data";
import { saveRefreshedTokens } from "@/features/credentials/mutations";
import { isAccessTokenFresh } from "@/features/credentials/utils";
import type { Database } from "@/lib/effect/db";

function createOAuth2Client() {
  return new auth.OAuth2({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    // A token refresh takes no options of its own. API requests get this
    // timeout too, unless they set theirs.
    transporterOptions: { timeout: 5_000 },
  });
}

/** Signs requests to any Google API. */
export type GoogleAuthClient = ReturnType<typeof createOAuth2Client>;

/** Google gave no new access token; `cause` is the error of its client. */
export class GoogleAuthError extends Data.TaggedError("GoogleAuthError")<{
  cause: unknown;
}> {}

/**
 * Signs in to Google with a user's credential. Refreshes an expired token
 * first and saves the new one: Google's client would refresh it on its own,
 * but only after Google has refused a request with it, and the new token would
 * be lost.
 */
export class GoogleAuth extends Context.Service<
  GoogleAuth,
  {
    signIn(
      credential: CredentialsInfo,
    ): Effect.Effect<GoogleAuthClient, GoogleAuthError, Database>;
  }
>()("rallly/credentials/GoogleAuth") {
  static readonly layer = Layer.succeed(
    GoogleAuth,
    GoogleAuth.of({
      signIn: Effect.fn("GoogleAuth.signIn")(function* (credential) {
        const { accessToken, refreshToken } =
          yield* refreshTokenIfExpired(credential);
        const client = createOAuth2Client();
        client.setCredentials({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        return client;
      }),
    }),
  );
}

const refreshTokenIfExpired = Effect.fnUntraced(function* (
  credential: CredentialsInfo,
) {
  const { secret } = credential;
  const { refreshToken } = secret;
  if (isAccessTokenFresh(credential) || !refreshToken) {
    return secret;
  }

  const { accessToken, expiresAt } = yield* Effect.tryPromise({
    try: () => requestAccessToken(refreshToken),
    catch: (cause) => new GoogleAuthError({ cause }),
  });

  yield* saveRefreshedTokens({
    credential,
    // Google keeps the same refresh token across refreshes.
    tokens: { accessToken, refreshToken, expiresAt, scopes: credential.scopes },
  });

  return { accessToken, refreshToken };
});

async function requestAccessToken(refreshToken: string) {
  const client = createOAuth2Client();
  client.setCredentials({ refresh_token: refreshToken });
  // Without an access token this always asks for one.
  const { token } = await client.getAccessToken();
  if (!token) {
    throw new Error("Google returned no access token");
  }
  const { expiry_date } = client.credentials;
  return {
    accessToken: token,
    expiresAt: expiry_date ? new Date(expiry_date) : undefined,
  };
}
