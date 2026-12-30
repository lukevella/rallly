// Sign in scopes. Microsoft does not always list them among those it granted.
const SIGN_IN_SCOPES = ["openid", "profile", "email", "offline_access"];

// Microsoft names a Graph permission with or without the API it belongs to,
// and does not promise to keep the case it was asked with.
const normalizeScope = (scope: string) =>
  scope.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, "");

/** Whether every Graph permission among the required scopes was granted. */
export function hasMicrosoftScopes(granted: string[], required: string[]) {
  const names = new Set(granted.map(normalizeScope));
  return required
    .filter((scope) => !SIGN_IN_SCOPES.includes(scope))
    .every((scope) => names.has(normalizeScope(scope)));
}
