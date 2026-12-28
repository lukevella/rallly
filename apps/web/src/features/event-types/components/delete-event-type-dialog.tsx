"use client";

import { posthog } from "@rallly/posthog/client";
import type { AlertDialogProps } from "@rallly/ui/alert-dialog";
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
import { toast } from "@rallly/ui/sonner";
import { deleteEventTypeAction } from "@/features/event-types/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function DeleteEventTypeDialog({
  eventTypeId,
  eventTypeName,
  open,
  onOpenChange,
}: AlertDialogProps & {
  eventTypeId: string;
  eventTypeName: string;
}) {
  const { t } = useTranslation();
  const softDelete = useSafeAction(deleteEventTypeAction, {
    invalidates: ["eventTypes"],
  });

  const handleDelete = () => {
    toast.promise(
      softDelete.executeOrThrow({ id: eventTypeId }).then(() => {
        posthog?.capture("event_type_deletion:confirm");
      }),
      {
        loading: t("loading", { defaultValue: "Loading..." }),
        success: t("eventTypeDeleted", { defaultValue: "Event type deleted" }),
      },
    );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans
              i18nKey="deleteEventTypeTitle"
              defaults="Delete event type?"
            />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey="deleteEventTypeDescription"
              defaults="<b>{name}</b> will be hidden from creation pickers. This cannot be undone."
              values={{ name: eventTypeName }}
              components={{
                b: <b className="font-semibold text-foreground" />,
              }}
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="destructive" />}
            disabled={softDelete.isPending}
            onClick={handleDelete}
          >
            <Trans i18nKey="delete" defaults="Delete" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
