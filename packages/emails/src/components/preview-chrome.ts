import type { EmailChrome } from "../types";

/**
 * Sample branding/env used by the react-email preview server (`pnpm dev`).
 * Real sends build `chrome` from the caller's branding + env via `resolveChrome`.
 */
export const previewChrome: EmailChrome = {
  logoUrl: "https://d39ixtfgglw55o.cloudfront.net/images/rallly-logo-mark.png",
  baseUrl: "https://app.rallly.co",
  domain: "app.rallly.co",
  shareUrl: "https://rallly.co",
  shareDomain: "rallly.co",
  supportEmail: "support@rallly.co",
  appName: "Rallly",
  primaryColor: "#4f46e5",
  hideAttribution: false,
};
