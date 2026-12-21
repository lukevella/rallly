"use client";

import { posthog } from "@rallly/posthog/client";
import { CircleHelpIcon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { InviteSheet } from "../invite-sheet";

export function InviteHelpSheet({
  pollId,
  children,
}: {
  pollId: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("invite");

  return (
    <InviteSheet
      label={t("inviteNavHelp", { defaultValue: "Help" })}
      icon={<CircleHelpIcon />}
      title={
        <Trans ns="invite" i18nKey="inviteHelpTitle" defaults="How to vote" />
      }
      className="sm:max-w-xl"
      onOpen={() =>
        posthog?.capture("poll_vote:help_open", { poll_id: pollId })
      }
    >
      <div className="p-4 sm:p-6">{children}</div>
    </InviteSheet>
  );
}
