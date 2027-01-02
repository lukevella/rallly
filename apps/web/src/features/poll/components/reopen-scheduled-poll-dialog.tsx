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
import { reopenPollAction } from "@/features/poll/actions";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Reopens a scheduled poll, which cancels its event if it still has one. */
export function ReopenScheduledPollDialog({
  pollId,
  eventId,
  ...props
}: AlertDialogProps & { pollId: string; eventId: string | null }) {
  const { t } = useTranslation();
  const { data: space } = useSpace();
  const reopenPoll = useSafeAction(reopenPollAction, {
    invalidates: ["search"],
  });

  // Handled at the call site, not in hook callbacks: the action refreshes the
  // server rendered page, whose new status unmounts this dialog, and
  // useAction's callbacks do not run after an unmount.
  const handleReopen = async () => {
    const id = toast.loading(t("loading", { defaultValue: "Loading..." }));
    const res = await reopenPoll
      .executeOrThrow({ pollId, eventId })
      // useSafeAction reports the error
      .catch(() => null);
    // Opened again meanwhile, it may ask about an event that is gone.
    props.onOpenChange?.(false);
    if (!res) {
      toast.dismiss(id);
      return;
    }
    const refusal = getOpenPollLimitRefusal(res);
    if (refusal) {
      toast.dismiss(id);
      showOpenPollLimit("reopen", refusal.usage);
      return;
    }
    if (res.ok && res.notificationsFailed) {
      toast.error(
        t("reopenScheduledPollNotifyFailed", {
          defaultValue:
            "The poll was reopened, but participants couldn't be emailed.",
        }),
        { id },
      );
      return;
    }
    toast.success(t("pollReopened", { defaultValue: "Poll reopened" }), {
      id,
    });
  };
  return (
    <AlertDialog {...props}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans
              i18nKey="reopenScheduledPollDialogTitle"
              defaults="Reopen poll?"
            />
          </AlertDialogTitle>
          <AlertDialogDescription>
            {eventId === null ? (
              <Trans
                i18nKey="reopenScheduledPollNoEventDescription"
                defaults="Participants will be able to change their responses again."
              />
            ) : space.sendsParticipantEmails ? (
              <Trans
                i18nKey="reopenScheduledPollDialogDescription"
                defaults="The event will be canceled and its guests will be notified. Participants will be able to change their responses again."
              />
            ) : (
              <Trans
                i18nKey="reopenScheduledPollNoEmailsDescription"
                defaults="The event will be canceled. Rallly won't email its guests because participant emails are turned off for this space. Participants will be able to change their responses again."
              />
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="primary" />}
            disabled={reopenPoll.isPending}
            onClick={handleReopen}
          >
            <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
