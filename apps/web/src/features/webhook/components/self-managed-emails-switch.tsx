"use client";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@rallly/ui/field";
import { toast } from "@rallly/ui/sonner";
import { Switch } from "@rallly/ui/switch";
import React from "react";
import { showPayWall } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { setSelfManagedParticipantEmailsAction } from "../actions";

export function SelfManagedEmailsSwitch({
  enabled,
  needsUpgrade,
}: {
  enabled: boolean;
  needsUpgrade: boolean;
}) {
  const { t } = useTranslation();
  const setSelfManaged = useSafeAction(setSelfManagedParticipantEmailsAction);

  // Optimistic value shown until the post-action router refresh delivers
  // the saved one; reverts automatically if the action fails.
  const [checked, setChecked] = React.useOptimistic(enabled);

  const toggle = (next: boolean) => {
    if (next && needsUpgrade) {
      showPayWall({ from: "self-managed-emails" });
      return;
    }

    React.startTransition(async () => {
      setChecked(next);
      try {
        await setSelfManaged.executeOrThrow({ enabled: next });
        toast.success(t("saved", { defaultValue: "Saved" }));
      } catch {
        // useSafeAction reports the error
      }
    });
  };

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor="self-managed-emails">
          <Trans
            i18nKey="selfManagedEmails"
            defaults="Self-managed participant emails"
          />
          {needsUpgrade ? <ProBadge /> : null}
        </FieldLabel>
        <FieldDescription>
          <Trans
            i18nKey="selfManagedEmailsDescription"
            defaults="Rallly stops emailing participants in this space, and your own system emails them instead. Emails to you and your members still go out."
          />
        </FieldDescription>
      </FieldContent>
      <Switch
        id="self-managed-emails"
        checked={checked}
        onCheckedChange={toggle}
        disabled={setSelfManaged.isPending}
      />
    </Field>
  );
}
