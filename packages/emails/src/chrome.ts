import { absoluteUrl, shareUrl } from "@rallly/utils/absolute-url";

import type { EmailBranding, EmailChrome } from "./types";

function stripProtocol(url: string) {
  return url.replace(/(^\w+:|^)\/\//, "");
}

/**
 * Resolves the caller's branding plus deployment env constants (app and
 * share URLs, support email) into the `chrome` an email template renders with.
 */
export function resolveChrome(branding: EmailBranding): EmailChrome {
  const url = absoluteUrl();
  const publicUrl = shareUrl();
  return {
    ...branding,
    baseUrl: url,
    domain: stripProtocol(url),
    shareUrl: publicUrl,
    shareDomain: stripProtocol(publicUrl),
    supportEmail: process.env.SUPPORT_EMAIL ?? "",
  };
}
