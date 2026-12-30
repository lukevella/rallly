"use client";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@rallly/ui/alert-dialog";
import { Button } from "@rallly/ui/button";
import { Checkbox } from "@rallly/ui/checkbox";
import { useDialog } from "@rallly/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@rallly/ui/field";
import { Label } from "@rallly/ui/label";
import { toast } from "@rallly/ui/sonner";
import { Switch } from "@rallly/ui/switch";
import React from "react";
import { Link } from "@/components/link";
import { showPayWall } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { setSelfManagedParticipantEmailsAction } from "../actions";
import { getSelfManagedEmailsDocsPath } from "../constants";

function DocsLink({ children }: { children?: React.ReactNode }) {
  return (
    <Link
      className="text-link"
      href={getSelfManagedEmailsDocsPath()}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </Link>
  );
}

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

  const dialog = useDialog();
  const [acknowledged, setAcknowledged] = React.useState(false);

  const save = (next: boolean) => {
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

  const handleCheckedChange = (next: boolean) => {
    if (!next) {
      save(false);
      return;
    }

    if (needsUpgrade) {
      showPayWall({ from: "self-managed-emails" });
      return;
    }

    // Participants pay for this choice, not the owner, so it is confirmed
    // afresh each time.
    setAcknowledged(false);
    dialog.trigger();
  };

  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="self-managed-emails">
            <Trans
              i18nKey="selfManagedEmails"
              defaults="Turn off participant emails"
            />
            {needsUpgrade ? <ProBadge /> : null}
          </FieldLabel>
          <FieldDescription>
            <Trans
              i18nKey="selfManagedEmailsDescription"
              defaults="Rallly won't email participants in this space. Use webhooks to send your own emails instead. <a>Learn more</a>"
              components={{ a: <DocsLink /> }}
            />
          </FieldDescription>
          {/* The saved choice outlives Pro, so a space that downgraded can
            still clear it before it takes effect again. */}
          {needsUpgrade && checked ? (
            <FieldDescription>
              <Trans
                i18nKey="selfManagedEmailsInactive"
                defaults="Not active without Pro. Rallly is emailing participants until this space upgrades."
              />
            </FieldDescription>
          ) : null}
        </FieldContent>
        <Switch
          id="self-managed-emails"
          checked={checked}
          onCheckedChange={handleCheckedChange}
          disabled={setSelfManaged.isPending}
        />
      </Field>
      <AlertDialog {...dialog.dialogProps}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans
                i18nKey="selfManagedEmailsConfirmTitle"
                defaults="Turn off participant emails?"
              />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="selfManagedEmailsConfirmDescription"
                defaults="Participants will stop getting invites, confirmations and schedule changes from Rallly. This can make the experience worse for them. <a>See what you need to handle</a>"
                components={{ a: <DocsLink /> }}
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-start gap-2">
            <Checkbox
              id="self-managed-emails-acknowledge"
              className="mt-0.5"
              checked={acknowledged}
              onCheckedChange={setAcknowledged}
            />
            <Label
              htmlFor="self-managed-emails-acknowledge"
              className="text-pretty text-sm leading-normal"
            >
              <Trans
                i18nKey="selfManagedEmailsAcknowledge"
                defaults="I understand that this can make the experience worse for participants, and that I need to send these emails myself"
              />
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={!acknowledged}
              onClick={() => save(true)}
            >
              <Trans
                i18nKey="selfManagedEmailsConfirm"
                defaults="Turn off emails"
              />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
