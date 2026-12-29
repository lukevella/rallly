import * as Sentry from "@sentry/nextjs";

/**
 * Codes a visitor's browser or network causes: suspected bots (300*, 600*),
 * challenge timeouts and a wrong clock. The widget retries them, and it runs
 * on every page load whether or not anyone submits, so on their own they say
 * nothing about a blocked person. `reportCaptchaBlocked` covers that.
 * https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes/
 */
const visitorErrorCode = /^(300|600)|^(110600|110620|200100)$/;

const unauthorizedDomainCode = "110200";

/** Our own code, not Cloudflare's: the widget's script could not be loaded. */
export const scriptLoadErrorCode = "script_load_failed";

/** The latest error of the mounted widget, cleared when a challenge passes. */
let lastErrorCode: string | undefined;

/**
 * The error a widget reported before it produced a token. Keyed by token so a
 * late rejection is not described by the error of a newer challenge.
 */
const errorCodeByToken = new Map<string, string>();

export function shouldReportTurnstileError(code: string, hostname: string) {
  if (visitorErrorCode.test(code)) {
    return false;
  }
  // Deployment URLs are not authorized for the site key on purpose.
  if (code === unauthorizedDomainCode && hostname.endsWith(".vercel.app")) {
    return false;
  }
  return true;
}

export function recordTurnstileError(code: string) {
  lastErrorCode = code;
}

export function recordTurnstileSuccess(token: string) {
  if (lastErrorCode) {
    errorCodeByToken.set(token, lastErrorCode);
  }
  lastErrorCode = undefined;
}

export function clearTurnstileError() {
  lastErrorCode = undefined;
}

export function reportTurnstileError(code: string) {
  Sentry.captureMessage("Turnstile challenge failed", {
    level: "warning",
    tags: { turnstile_error_code: code },
    fingerprint: ["turnstile-challenge-failed", code],
  });
}

/**
 * Reports a person who asked for a code and could not get one because of the
 * captcha. `no_token` means the widget never produced a token, `rejected`
 * means the server refused the request's token.
 */
export function reportCaptchaBlocked({
  form,
  ...block
}: {
  form: "login" | "resend_code" | "rsvp";
} & (
  | { reason: "no_token" }
  | { reason: "rejected"; captchaToken: string | undefined }
)) {
  const { reason } = block;
  const errorCode =
    block.reason === "no_token"
      ? lastErrorCode
      : errorCodeByToken.get(block.captchaToken ?? "");

  Sentry.captureMessage("Captcha blocked a submission", {
    level: "warning",
    tags: {
      captcha_form: form,
      captcha_reason: reason,
      // "none" when the widget reported no error during this attempt.
      turnstile_error_code: errorCode ?? "none",
    },
    fingerprint: ["captcha-blocked", form, reason],
  });
}

/** Error codes the Better Auth captcha plugin answers with. */
export function isCaptchaRejection(code: string | undefined) {
  return (
    code === "MISSING_RESPONSE" ||
    code === "VERIFICATION_FAILED" ||
    // The plugin could not reach Cloudflare to verify the token.
    code === "UNKNOWN_ERROR"
  );
}
