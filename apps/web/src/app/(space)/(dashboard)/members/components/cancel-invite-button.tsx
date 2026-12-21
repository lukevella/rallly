"use client";

import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { cancelInviteAction } from "@/features/space/member/actions";
import { Trans, useTranslation } from "@/i18n/client";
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
  const { t } = useTranslation();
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
      <Dialog {...cancelInviteDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="cancelInvite" defaults="Cancel invite" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="cancelInviteConfirmation"
                defaults="Are you sure you want to cancel the invite for {email}?"
                values={{ email: inviteEmail }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              loading={cancelInvite.isPending}
              onClick={async () => {
                // Handled at the call site, not in hook callbacks: the
                // members page refresh removes this row, and hook callbacks
                // do not run after unmount.
                try {
                  await cancelInvite.executeOrThrow({ inviteId });
                  toast.success(
                    t("inviteCanceledSuccess", {
                      defaultValue: "Invite canceled successfully",
                    }),
                  );
                } catch {
                  // useSafeAction reports the error.
                } finally {
                  cancelInviteDialog.dismiss();
                }
              }}
            >
              <Trans i18nKey="confirm" defaults="Confirm" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
