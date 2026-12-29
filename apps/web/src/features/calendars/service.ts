import "server-only";

import { createLogger } from "@rallly/logger";
import { GoogleCalendarService } from "@/features/calendars/google/service";
import type { CredentialsInfo } from "@/features/credentials/data";
import { replaceOAuthCredentialTokens } from "@/features/credentials/mutations";
import { isAccessTokenFresh } from "@/features/credentials/utils";
import { runEffect } from "@/lib/effect/run";

const logger = createLogger("calendars/service");

export const createCalendarService = async ({
  provider,
  credential,
}: {
  provider: string;
  credential: CredentialsInfo;
}) => {
  switch (provider) {
    case "google":
      return new GoogleCalendarService({
        credentials: await refreshGoogleTokenIfExpired(credential),
      });
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
};

/**
 * Google's client would refresh an expired token on its own, but only after
 * Google has refused a request with it, and the new token would be lost.
 */
async function refreshGoogleTokenIfExpired(credential: CredentialsInfo) {
  const { secret } = credential;
  if (isAccessTokenFresh(credential) || !secret.refreshToken) {
    return secret;
  }

  const { accessToken, expiresAt } =
    await GoogleCalendarService.refreshAccessToken(secret.refreshToken);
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
