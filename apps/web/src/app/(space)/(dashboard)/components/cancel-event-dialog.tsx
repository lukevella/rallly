"use client";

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
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { cancelScheduledEventAction } from "../actions";

export function CancelEventDialog({
  eventId,
  ...props
}: AlertDialogProps & { eventId: string }) {
  const { t } = useTranslation();
  const { data: space } = useSpace();
  // The action refreshes the server rendered page the event is listed on.
  const cancelEvent = useSafeAction(cancelScheduledEventAction, {
    invalidates: ["search"],
  });

  const handleCancelEvent = () => {
    toast.promise(cancelEvent.executeOrThrow({ eventId }), {
      loading: t("loading", { defaultValue: "Loading..." }),
      success: t("eventCanceled", { defaultValue: "Event canceled" }),
    });
  };

  return (
    <AlertDialog {...props}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey="cancelEvent" defaults="Cancel event" />
          </AlertDialogTitle>
          <AlertDialogDescription>
            {space.sendsParticipantEmails ? (
              <Trans
                i18nKey="cancelEventConfirmDescription"
                defaults="The event will be canceled and its guests will be notified."
              />
            ) : (
              <Trans
                i18nKey="cancelEventNoEmailsDescription"
                defaults="The event will be canceled. Rallly won't email its guests because participant emails are turned off for this space."
              />
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="default" />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="destructive" />}
            disabled={cancelEvent.isPending}
            onClick={handleCancelEvent}
          >
            <Trans i18nKey="cancelEvent" defaults="Cancel event" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
