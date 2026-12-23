"use client";

import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { deleteEventTypeAction } from "@/features/event-types/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function DeleteEventTypeDialog({
  eventTypeId,
  eventTypeName,
  open,
  onOpenChange,
}: DialogProps & {
  eventTypeId: string;
  eventTypeName: string;
}) {
  const softDelete = useSafeAction(deleteEventTypeAction);

  const handleDelete = () => {
    toast.promise(
      softDelete.executeOrThrow({ id: eventTypeId }).then(() => {
        posthog?.capture("event_type_deletion:confirm");
      }),
      {
        loading: <Trans i18nKey="loading" defaults="Loading..." />,
        success: (
          <Trans i18nKey="eventTypeDeleted" defaults="Event type deleted" />
        ),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            <Trans
              i18nKey="deleteEventTypeTitle"
              defaults="Delete event type?"
            />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="deleteEventTypeDescription"
              defaults="<b>{name}</b> will be hidden from creation pickers. This cannot be undone."
              values={{ name: eventTypeName }}
              components={{
                b: <b className="font-semibold text-foreground" />,
              }}
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <DialogClose
            render={<Button variant="destructive" />}
            disabled={softDelete.isPending}
            onClick={handleDelete}
          >
            <Trans i18nKey="delete" defaults="Delete" />
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
