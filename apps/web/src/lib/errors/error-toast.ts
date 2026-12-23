"use client";
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { useTranslation } from "@/i18n/client";
import { signOut } from "@/lib/auth-client";
import type { AppErrorCode } from "@/lib/errors/app-error";

/**
 * The error toasts for a failed request, shared by server actions
 * (`useSafeAction`) and tRPC (`QueryProvider`): the error codes
 * `handleServerError` returns and tRPC's error codes share their names.
 */
export function useErrorToast() {
  const { t } = useTranslation("invite");

  return React.useMemo(() => {
    function showNetworkErrorToast() {
      toast.error(
        t("actionErrorNetwork", {
          defaultValue:
            "Unable to reach the server. Please check your connection and try again.",
        }),
        { id: "network-error" },
      );
    }

    function showErrorToast(code: string | undefined) {
      switch (code as AppErrorCode | undefined) {
        case "INVALID_SESSION":
          // Never sign out automatically — a failed sign out turns this
          // into an infinite loop with the login page.
          toast.error(
            t("actionErrorInvalidSession", {
              defaultValue: "Your session is no longer valid",
            }),
            {
              id: "invalid-session",
              duration: Number.POSITIVE_INFINITY,
              action: {
                label: t("signOut", { defaultValue: "Sign out" }),
                onClick: () => {
                  signOut().finally(() => {
                    window.location.href = "/login";
                  });
                },
              },
            },
          );
          break;
        // Finalizing a poll mints the meeting link first; these carry their
        // own remedy and must not be reported as a generic server error.
        case "CONFERENCING_NOT_CONNECTED":
          toast.error(
            t("actionErrorConferencingNotConnected", {
              defaultValue:
                "Your video call account is not connected. Connect it in Conferencing settings and try again.",
            }),
          );
          break;
        // Only Google Meet reports this today, so the copy names it.
        // The poll owner's account hosts the meeting, whichever member books it.
        case "CONFERENCING_MISSING_PERMISSION":
          toast.error(
            t("actionErrorConferencingMissingPermission", {
              defaultValue:
                "Google Meet is connected without the permission to create meetings. The poll owner needs to disconnect it in Conferencing settings, then connect it again and select that permission.",
            }),
          );
          break;
        // Only Microsoft Teams reports this today, so the copy names it.
        case "CONFERENCING_CANNOT_HOST":
          toast.error(
            t("actionErrorConferencingCannotHost", {
              defaultValue:
                "Microsoft Teams couldn't create the meeting. Check that your Microsoft account has a Teams license and that you can open Teams with it, then try again.",
            }),
          );
          break;
        case "CONFERENCING_FAILED":
          toast.error(
            t("actionErrorConferencingFailed", {
              defaultValue:
                "We couldn't create the meeting link. Check your account in Conferencing settings and try again.",
            }),
          );
          break;
        case "UNAUTHORIZED":
          toast.error(
            t("actionErrorUnauthorized", {
              defaultValue: "You are not authorized to perform this action",
            }),
            { id: "unauthorized" },
          );
          break;
        case "FORBIDDEN":
          toast.error(
            t("actionErrorForbidden", {
              defaultValue: "You are not allowed to perform this action",
            }),
          );
          break;
        case "NOT_FOUND":
          toast.error(
            t("actionErrorNotFound", {
              defaultValue: "The resource was not found",
            }),
          );
          break;
        case "POLL_CHANGED":
          toast.error(
            t("actionErrorPollChanged", {
              defaultValue:
                "This poll was changed since you opened it. Check it and try again.",
            }),
          );
          break;
        case "TOO_MANY_REQUESTS":
          toast.error(
            t("actionErrorTooManyRequests", {
              defaultValue: "You are making too many requests",
            }),
          );
          break;
        case "PAYLOAD_TOO_LARGE":
          toast.error(
            t("actionErrorPayloadTooLarge", {
              defaultValue:
                "The file you uploaded is too large. Please try a smaller file.",
            }),
          );
          break;
        case "PAYMENT_REQUIRED":
          toast.error(
            t("actionErrorPaymentRequired", {
              defaultValue: "You need to upgrade to perform this action",
            }),
          );
          break;
        case "SERVICE_UNAVAILABLE":
          toast.error(
            t("actionErrorServiceUnavailable", {
              defaultValue:
                "The service required to perform this action is not available",
            }),
          );
          break;
        default:
          toast.error(
            t("actionErrorInternalServerError", {
              defaultValue: "An internal server error occurred",
            }),
          );
          break;
      }
    }

    return { showErrorToast, showNetworkErrorToast };
  }, [t]);
}
