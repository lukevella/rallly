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
import { isNavigationError } from "next-safe-action";

import { deletePollAction } from "@/features/poll/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function DeletePollDialog({
  pollId,
  title,
  redirectTo,
  onDeleted,
  ...props
}: DialogProps & {
  pollId: string;
  title: string;
  redirectTo?: "/polls";
  onDeleted?: () => void;
}) {
  // Settled at the call site, not in a hook callback: refreshing a list can
  // unmount this dialog before a hook callback would run.
  const deletePoll = useSafeAction(deletePollAction);

  return (
    <Dialog {...props}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="deletePoll" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="deletePollConfirmation"
              defaults="<pollTitle /> and all its responses will be deleted. This cannot be undone."
              components={{
                pollTitle: <b className="font-semibold">{title}</b>,
              }}
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" />
          </DialogClose>
          <DialogClose
            render={<Button variant="destructive" />}
            onClick={() => {
              const deleted = deletePoll
                .executeOrThrow({ pollId, redirectTo })
                .then(() => onDeleted?.())
                .catch((error) => {
                  // A redirect means the poll is gone and Next.js is leaving the page
                  if (isNavigationError(error)) return;
                  throw error;
                });
              toast.promise(deleted, {
                loading: <Trans i18nKey="loading" defaults="Loading..." />,
                success: (
                  <Trans i18nKey="pollDeleted" defaults="Poll deleted" />
                ),
                error: (
                  <Trans
                    i18nKey="pollDeleteError"
                    defaults="Failed to delete poll"
                  />
                ),
              });
            }}
          >
            <Trans i18nKey="delete" />
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
