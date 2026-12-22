"use client";

import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import { closePollAction } from "@/features/poll/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function ClosePollDialog({
  pollId,
  ...props
}: DialogProps & { pollId: string }) {
  // The action refreshes the server rendered page, so the new status shows.
  const closePoll = useSafeAction(closePollAction);

  const handleClose = async () => {
    try {
      await closePoll.executeOrThrow({ pollId });
    } catch {
      // useSafeAction reports the error
      return;
    }
    props.onOpenChange?.(false);
  };
  return (
    <Dialog
      {...props}
      onOpenChange={(open) => {
        // A running action can't be canceled, so wait for its result.
        if (!closePoll.isPending) {
          props.onOpenChange?.(open);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="closePollDialogTitle" defaults="Close poll?" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="closePollDialogDescription"
              defaults="Participants won't be able to add or change their responses. You can reopen the poll at any time."
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            disabled={closePoll.isPending}
            onClick={() => props.onOpenChange?.(false)}
          >
            <Trans i18nKey="cancel" defaults="Cancel" />
          </Button>
          <Button
            variant="primary"
            loading={closePoll.isPending}
            onClick={handleClose}
          >
            <Trans i18nKey="closePollDialogConfirm" defaults="Close poll" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
