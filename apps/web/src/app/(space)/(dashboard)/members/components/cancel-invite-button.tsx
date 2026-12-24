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
import { useDialog } from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { cancelInviteAction } from "@/features/space/member/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function CancelInviteButton({
  inviteId,
  inviteEmail,
  disabled,
}: {
  inviteId: string;
  inviteEmail: string;
  disabled?: boolean;
}) {
  const cancelInviteDialog = useDialog();
  const cancelInvite = useSafeAction(cancelInviteAction);

  return (
    <>
      <Button
        size="sm"
        disabled={disabled}
        onClick={() => {
          cancelInviteDialog.trigger();
        }}
      >
        <Trans i18nKey="cancel" defaults="Cancel" />
      </Button>
      <AlertDialog {...cancelInviteDialog.dialogProps}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans i18nKey="cancelInvite" defaults="Cancel invite" />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="cancelInviteConfirmation"
                defaults="Are you sure you want to cancel the invite for {email}?"
                values={{ email: inviteEmail }}
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={cancelInvite.isPending}
              onClick={() => {
                toast.promise(cancelInvite.executeOrThrow({ inviteId }), {
                  loading: <Trans i18nKey="loading" defaults="Loading..." />,
                  success: (
                    <Trans
                      i18nKey="inviteCanceledSuccess"
                      defaults="Invite canceled successfully"
                    />
                  ),
                });
              }}
            >
              <Trans i18nKey="confirm" defaults="Confirm" />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
