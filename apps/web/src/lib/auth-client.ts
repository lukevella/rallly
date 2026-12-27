import { posthog } from "@rallly/posthog/client";
import { absoluteUrl, publicUrl } from "@rallly/utils/absolute-url";
import {
  anonymousClient,
  emailOTPClient,
  inferAdditionalFields,
  lastLoginMethodClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { Auth } from "@/lib/auth";
import { LAST_LOGIN_METHOD_COOKIE_NAME } from "@/lib/auth-config";
import { clearBrowserQueryCache } from "@/lib/query-client";

// Public pages may be served from their own origin, which forwards the auth
// API. A call to the app's origin from there would be blocked by CORS.
function getAuthBaseUrl() {
  const isPublicOrigin =
    typeof window !== "undefined" &&
    window.location.origin === new URL(publicUrl()).origin;

  return isPublicOrigin
    ? new URL("/api/better-auth", window.location.origin).href
    : absoluteUrl("/api/better-auth");
}

export const authClient = createAuthClient({
  baseURL: getAuthBaseUrl(),
  plugins: [
    inferAdditionalFields<Auth>(),
    emailOTPClient(),
    lastLoginMethodClient({ cookieName: LAST_LOGIN_METHOD_COOKIE_NAME }),
    anonymousClient(),
  ],
});

export async function signOut() {
  await authClient.signOut();
  posthog?.reset();
  clearBrowserQueryCache();
}
