"use client";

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
import { closePollAction } from "@/features/poll/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function ClosePollDialog({
  pollId,
  ...props
}: DialogProps & { pollId: string }) {
  // The action refreshes the server rendered page, so the new status shows.
  const closePoll = useSafeAction(closePollAction);

  const handleClose = () => {
    toast.promise(closePoll.executeOrThrow({ pollId }), {
      loading: <Trans i18nKey="loading" defaults="Loading..." />,
      success: <Trans i18nKey="pollClosed" defaults="Poll closed" />,
    });
  };
  return (
    <Dialog {...props}>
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
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <DialogClose
            render={<Button variant="primary" />}
            disabled={closePoll.isPending}
            onClick={handleClose}
          >
            <Trans i18nKey="closePollDialogConfirm" defaults="Close poll" />
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
