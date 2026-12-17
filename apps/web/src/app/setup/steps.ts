import {
  buildSafeRedirectUrl,
  validateRedirectUrl,
} from "@/lib/utils/redirect";

export const setupSteps = ["profile", "space"] as const;

export type SetupStep = (typeof setupSteps)[number];

/**
 * Where the user was headed before setup, if anywhere. A redirectTo back
 * into setup itself (a session that lapsed mid-flow comes back through
 * /login with the step it was on) or to the home page is no destination.
 */
function getDestination(redirectTo?: string) {
  const url = validateRedirectUrl(redirectTo);
  if (!url || url === "/" || /^\/setup(?:[/?#]|$)/.test(url)) {
    return undefined;
  }
  return url;
}

export function getSetupStepHref(step: SetupStep, redirectTo?: string) {
  return buildSafeRedirectUrl({
    destination: `/setup/${step}`,
    returnUrl: getDestination(redirectTo),
  });
}

export function getSetupDoneHref(redirectTo?: string) {
  return getDestination(redirectTo) ?? "/";
}
