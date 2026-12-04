"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { PlusIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { ContactFormDialog } from "./contact-form-dialog";

export function AddContactButton({
  variant = "primary",
}: {
  variant?: "primary" | "default";
}) {
  const dialog = useDialog();

  return (
    <>
      <Button variant={variant} onClick={() => dialog.trigger()}>
        <PlusIcon data-icon="inline-start" />
        <Trans i18nKey="addContact" defaults="Add contact" />
      </Button>
      <ContactFormDialog {...dialog.dialogProps} />
    </>
  );
}
