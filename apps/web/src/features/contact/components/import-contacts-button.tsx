"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { UploadIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { ImportContactsDialog } from "./import-contacts-dialog";

export function ImportContactsButton({ spaceId }: { spaceId: string }) {
  const dialog = useDialog();

  return (
    <>
      <Button onClick={() => dialog.trigger()}>
        <UploadIcon data-icon="inline-start" />
        <Trans i18nKey="importContactsButton" defaults="Import" />
      </Button>
      <ImportContactsDialog spaceId={spaceId} {...dialog.dialogProps} />
    </>
  );
}
