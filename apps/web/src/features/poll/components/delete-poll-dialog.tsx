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
import { isNavigationError } from "next-safe-action";

import { deletePollAction } from "@/features/poll/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function DeletePollDialog({
  pollId,
  title,
  redirectTo,
  onDeleted,
  ...props
}: AlertDialogProps & {
  pollId: string;
  title: string;
  redirectTo?: "/polls";
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  // Settled at the call site, not in a hook callback: refreshing a list can
  // unmount this dialog before a hook callback would run.
  // Not the poll's own queries: this dialog also opens on the page of the poll
  // it deletes, where refetching them would fail with NOT_FOUND.
  const deletePoll = useSafeAction(deletePollAction, {
    invalidates: ["search"],
  });

  return (
    <AlertDialog {...props}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey="deletePoll" />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey="deletePollConfirmation"
              defaults="<pollTitle /> and all its responses will be deleted. This cannot be undone."
              components={{
                pollTitle: <b className="font-semibold">{title}</b>,
              }}
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="destructive" />}
            disabled={deletePoll.isPending}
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
                loading: t("loading", { defaultValue: "Loading..." }),
                success: t("pollDeleted", { defaultValue: "Poll deleted" }),
              });
            }}
          >
            <Trans i18nKey="delete" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
