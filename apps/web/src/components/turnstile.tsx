"use client";

import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { Turnstile as TurnstileWidget } from "@marsidev/react-turnstile";
import React from "react";
import {
  clearTurnstileError,
  recordTurnstileError,
  reportTurnstileError,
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

  React.useEffect(() => clearTurnstileError, []);

  return (
    <TurnstileWidget
      ref={ref}
      siteKey={siteKey}
      style={isInteractive ? undefined : { display: "none" }}
      onBeforeInteractive={() => setIsInteractive(true)}
      onAfterInteractive={() => setIsInteractive(false)}
      onSuccess={(token) => {
        clearTurnstileError();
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
