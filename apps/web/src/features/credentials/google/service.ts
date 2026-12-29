import "server-only";

import { auth } from "@googleapis/oauth2";
import { createLogger } from "@rallly/logger";
import { env } from "@/env";
import type { CredentialsInfo } from "@/features/credentials/data";
import { replaceOAuthCredentialTokens } from "@/features/credentials/mutations";
import { isAccessTokenFresh } from "@/features/credentials/utils";
import { runEffect } from "@/lib/effect/run";

const logger = createLogger("credentials/google");

function createOAuth2Client() {
  return new auth.OAuth2({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    // A token refresh takes no options of its own. API requests get this
    // timeout too, unless they set theirs.
    transporterOptions: { timeout: 5_000 },
  });
}

export type GoogleAuth = ReturnType<typeof createOAuth2Client>;

/**
 * Signs requests to any Google API with the user's credential. Refreshes an
 * expired token first and saves the new one: Google's client would refresh it
 * on its own, but only after Google has refused a request with it, and the new
 * token would be lost.
 */
export async function createGoogleAuth(credential: CredentialsInfo) {
  const { accessToken, refreshToken } = await refreshTokenIfExpired(credential);
  const client = createOAuth2Client();
  client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  return client;
}

async function refreshTokenIfExpired(credential: CredentialsInfo) {
  const { secret } = credential;
  if (isAccessTokenFresh(credential) || !secret.refreshToken) {
    return secret;
  }

  const { accessToken, expiresAt } = await refreshGoogleAccessToken(
    secret.refreshToken,
  );
  const tokens = {
    accessToken,
    // Google keeps the same one across refreshes.
    refreshToken: secret.refreshToken,
    expiresAt,
    scopes: credential.scopes,
  };

  try {
    await runEffect(
      replaceOAuthCredentialTokens({
        id: credential.id,
        updatedAt: credential.updatedAt,
        tokens,
      }),
    );
  } catch (error) {
    // The new token works without being saved, so the request goes on.
    logger.error(
      { err: error, credentialId: credential.id },
      "Failed to save a refreshed Google token",
    );
  }

  return tokens;
}

export async function refreshGoogleAccessToken(refreshToken: string) {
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
