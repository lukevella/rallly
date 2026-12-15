"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { PlusIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { ContactGroupFormDialog } from "./contact-group-form-dialog";

export function NewContactGroupButton({
  variant = "primary",
  spaceId,
}: {
  variant?: "primary" | "default";
  spaceId: string;
}) {
  const dialog = useDialog();

  return (
    <>
      <Button variant={variant} onClick={() => dialog.trigger()}>
        <PlusIcon data-icon="inline-start" />
        <Trans i18nKey="newContactGroup" defaults="New group" />
      </Button>
      <ContactGroupFormDialog {...dialog.dialogProps} spaceId={spaceId} />
    </>
  );
}
