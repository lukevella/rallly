"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { PlusIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { CreateEventTypeDialog } from "./create-event-type-dialog";

export function CreateEventTypeButton() {
  const dialog = useDialog();
  return (
    <>
      <Button variant="primary" onClick={() => dialog.trigger()}>
        <PlusIcon data-icon="inline-start" />
        <Trans i18nKey="newEventType" defaults="New event type" />
      </Button>
      <CreateEventTypeDialog {...dialog.dialogProps} />
    </>
  );
}
