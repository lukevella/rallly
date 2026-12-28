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
import { closePollAction } from "@/features/poll/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function ClosePollDialog({
  pollId,
  ...props
}: AlertDialogProps & { pollId: string }) {
  const { t } = useTranslation();
  // The action refreshes the server rendered page, so the new status shows.
  const closePoll = useSafeAction(closePollAction, { invalidates: ["search"] });

  const handleClose = () => {
    toast.promise(closePoll.executeOrThrow({ pollId }), {
      loading: t("loading", { defaultValue: "Loading..." }),
      success: t("pollClosed", { defaultValue: "Poll closed" }),
    });
  };
  return (
    <AlertDialog {...props}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey="closePollDialogTitle" defaults="Close poll?" />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey="closePollDialogDescription"
              defaults="Participants won't be able to add or change their responses. You can reopen the poll at any time."
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="primary" />}
            disabled={closePoll.isPending}
            onClick={handleClose}
          >
            <Trans i18nKey="closePollDialogConfirm" defaults="Close poll" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
