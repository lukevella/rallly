/**
 * Whether the access token can still be used. Checked a minute early so a
 * token that expires mid-request is not used. One of unknown age can't.
 */
export function isAccessTokenFresh(credential: {
  secret: { expiresAt?: string };
  expiresAt: Date | undefined;
}) {
  const expiresAt = credential.secret.expiresAt
    ? new Date(credential.secret.expiresAt)
    : credential.expiresAt;
  return Boolean(expiresAt && expiresAt.getTime() - 60_000 > Date.now());
}
