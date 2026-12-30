"use client";

import { posthog } from "@rallly/posthog/client";
import { toast } from "@rallly/ui/sonner";
import copy from "copy-to-clipboard";
import React from "react";
import { useTranslation } from "@/i18n/client";
import { useFlash } from "@/lib/flash/client";
import { OAUTH_FLASH_KEY } from "@/lib/oauth/constants";

// Many organizations let only an administrator approve access to calendars;
// this link lets the administrator grant it.
const outlookAdminConsentPath =
  "/api/integrations/admin-consent/outlook-calendar?redirect=/settings/calendars";

// Surfaces the outcome of the OAuth round trip once the user lands back here.
// Consuming the flash here also keeps a calendar outcome from lingering until
// another page that reads the same key picks it up.
export function CalendarConnectionFlash() {
  const { t } = useTranslation();
  const flash = useFlash(OAUTH_FLASH_KEY);

  React.useEffect(() => {
    if (!flash) return;
    if (flash.startsWith("connected:")) {
      toast.success(
        t("calendarConnected", { defaultValue: "Calendar connected" }),
      );
    } else if (flash.startsWith("admin_consent:")) {
      toast.success(
        t("calendarAdminConsentGranted", {
          defaultValue:
            "Approved. People in your organization can now connect their Outlook calendars.",
        }),
      );
    } else if (flash.startsWith("error:admin_consent_denied:")) {
      toast.error(
        t("calendarAdminConsentDenied", {
          defaultValue:
            "Outlook Calendar was not approved. People in your organization still can't connect it.",
        }),
      );
    } else if (flash === "error:missing_permission:google-calendar") {
      toast.error(
        t("calendarMissingPermission", {
          defaultValue: "Google Calendar wasn't connected",
        }),
        {
          description: t("calendarMissingPermissionDescription", {
            defaultValue:
              "Some calendar permissions weren't selected. Connect again and select all of them when Google asks what to allow.",
          }),
          duration: Number.POSITIVE_INFINITY,
          closeButton: true,
        },
      );
    } else if (flash.startsWith("error:no_mailbox:")) {
      toast.error(
        t("calendarNoMailbox", {
          defaultValue: "That Microsoft account has no Outlook calendar",
        }),
      );
    } else if (flash.endsWith(":outlook-calendar")) {
      // A failure here is often the organization's consent policy, which
      // only an administrator can resolve, so the toast stays until closed.
      toast.error(
        t("calendarConnectFailed", {
          defaultValue: "We couldn't connect that calendar. Please try again.",
        }),
        {
          description: t("calendarOutlookAdminConsentHint", {
            defaultValue:
              "If your organization requires admin approval, send this link to your IT administrator.",
          }),
          duration: Number.POSITIVE_INFINITY,
          closeButton: true,
          action: {
            label: t("copyLink", { defaultValue: "Copy link" }),
            onClick: (event) => {
              const link = new URL(
                outlookAdminConsentPath,
                window.location.origin,
              );
              if (!copy(link.href)) {
                // Keeps this toast open, so the link can be copied again.
                event.preventDefault();
                toast.error(
                  t("copyLinkFailed", {
                    defaultValue: "Couldn't copy the link. Try again.",
                  }),
                );
                return;
              }
              posthog?.capture("calendars:admin_consent_link_copy", {
                integration: "outlook-calendar",
              });
              toast.success(t("copied", { defaultValue: "Copied" }));
            },
          },
        },
      );
    } else if (flash.startsWith("error:")) {
      toast.error(
        t("calendarConnectFailed", {
          defaultValue: "We couldn't connect that calendar. Please try again.",
        }),
      );
    }
  }, [flash, t]);

  return null;
}
