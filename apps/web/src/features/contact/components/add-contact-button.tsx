"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { PlusIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { ContactFormDialog } from "./contact-form-dialog";

export function AddContactButton({
  spaceId,
  variant = "primary",
  group,
}: {
  spaceId: string;
  variant?: "primary" | "default";
  /** The group being viewed, which the contact joins. */
  group?: { id: string; name: string };
}) {
  const dialog = useDialog();

  return (
    <>
      <Button variant={variant} onClick={() => dialog.trigger()}>
        <PlusIcon data-icon="inline-start" />
        <Trans i18nKey="addContact" defaults="Add contact" />
      </Button>
      <ContactFormDialog
        {...dialog.dialogProps}
        spaceId={spaceId}
        group={group}
      />
    </>
  );
}
