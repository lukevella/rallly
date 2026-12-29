"use client";

import type { TurnstileInstance } from "@marsidev/react-turnstile";
import {
  DEFAULT_SCRIPT_ID,
  Turnstile as TurnstileWidget,
} from "@marsidev/react-turnstile";
import React from "react";
import {
  clearTurnstileError,
  recordTurnstileError,
  recordTurnstileSuccess,
  reportTurnstileError,
  scriptLoadErrorCode,
  shouldReportTurnstileError,
} from "@/lib/turnstile-report";

/**
 * Cloudflare Turnstile in interaction-only mode. Solves invisibly in the
 * background; the widget only appears when Cloudflare requires an
 * interactive challenge. While invisible, the container is removed from
 * the layout entirely so space-y/gap parents don't add a gap around it —
 * via inline style, since the library's own inline display would
 * override a class.
 */
export function Turnstile({
  ref,
  siteKey,
  language,
  onSuccess,
  onError,
}: {
  ref?: React.Ref<TurnstileInstance>;
  siteKey: string;
  language: string;
  onSuccess?: (token: string) => void;
  onError?: () => void;
}) {
  const [isInteractive, setIsInteractive] = React.useState(false);
  const reportedCodes = React.useRef(new Set<string>());

  const onErrorRef = React.useRef(onError);

  React.useEffect(() => {
    onErrorRef.current = onError;
  });

  React.useEffect(() => clearTurnstileError, []);

  // The widget adds its script in its own effect, which runs before this one.
  // Its `scriptOptions.onError` is not used because it removes the script's
  // onload callback and only reaches the widget that added the script.
  React.useEffect(() => {
    const script = document.getElementById(DEFAULT_SCRIPT_ID);
    let isMounted = true;

    script?.addEventListener("error", () => {
      // The widget never replaces an existing script tag, so a failed one
      // would stop the next widget from loading.
      script.remove();
      if (isMounted) {
        recordTurnstileError(scriptLoadErrorCode);
        onErrorRef.current?.();
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <TurnstileWidget
      ref={ref}
      siteKey={siteKey}
      style={isInteractive ? undefined : { display: "none" }}
      onBeforeInteractive={() => setIsInteractive(true)}
      onAfterInteractive={() => setIsInteractive(false)}
      onSuccess={(token) => {
        recordTurnstileSuccess(token);
        onSuccess?.(token);
      }}
      onError={(code) => {
        recordTurnstileError(code);
        onError?.();
        // The widget retries for as long as the tab stays open, so each code
        // is reported once.
        if (
          reportedCodes.current.has(code) ||
          !shouldReportTurnstileError(code, window.location.hostname)
        ) {
          return;
        }
        reportedCodes.current.add(code);
        reportTurnstileError(code);
      }}
      options={{
        language,
        size: "flexible",
        appearance: "interaction-only",
      }}
    />
  );
}
