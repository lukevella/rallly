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
import React from "react";
import { reopenPollAction } from "@/features/poll/actions";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import { NotifyCancellationField } from "@/features/scheduled-event/components/notify-cancellation-field";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Reopens a scheduled poll, which cancels its event. */
export function ReopenScheduledPollDialog({
  pollId,
  eventId,
  ...props
}: AlertDialogProps & { pollId: string; eventId: string | null }) {
  const { t } = useTranslation();
  const [notifyParticipants, setNotifyParticipants] = React.useState(true);
  const reopenPoll = useSafeAction(reopenPollAction);

  // Handled at the call site, not in hook callbacks: the action refreshes the
  // server rendered page, whose new status unmounts this dialog, and
  // useAction's callbacks do not run after an unmount.
  const handleReopen = async () => {
    const id = toast.loading(<Trans i18nKey="loading" defaults="Loading..." />);
    const res = await reopenPoll
      .executeOrThrow({ pollId, eventId, notifyParticipants })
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
      if (res.calendarRemoval !== "failed") {
        return;
      }
    }
    if (res.ok && res.calendarRemoval === "failed") {
      toast.warning(
        <Trans
          i18nKey="pollReopenedCalendarFailed"
          defaults="Poll reopened, but the event couldn't be removed from Google Calendar. The host needs to delete it there."
        />,
        // Beside the toast about the emails, not in its place.
        res.notificationsFailed ? undefined : { id },
      );
      return;
    }
    toast.success(<Trans i18nKey="pollReopened" defaults="Poll reopened" />, {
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
            <Trans
              i18nKey="reopenScheduledPollDialogDescription"
              defaults="The scheduled event will be canceled and participants will be able to change their responses again."
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <NotifyCancellationField
          checked={notifyParticipants}
          onCheckedChange={setNotifyParticipants}
        />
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
