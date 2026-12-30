"use client";

import { toast } from "@rallly/ui/sonner";
import React from "react";
import { useTranslation } from "@/i18n/client";
import { useFlash } from "@/lib/flash/client";
import { OAUTH_FLASH_KEY } from "@/lib/oauth/constants";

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
