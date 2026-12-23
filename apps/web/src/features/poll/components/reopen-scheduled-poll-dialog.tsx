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
  ...props
}: DialogProps & { pollId: string }) {
  const { t } = useTranslation();
  const [notifyParticipants, setNotifyParticipants] = React.useState(true);
  const reopenPoll = useSafeAction(reopenPollAction);

  // Handled at the call site, not in hook callbacks: the action refreshes the
  // server rendered page, whose new status unmounts this dialog, and
  // useAction's callbacks do not run after an unmount.
  const handleReopen = async () => {
    const res = await reopenPoll
      .executeOrThrow({ pollId, notifyParticipants })
      // useSafeAction reports the error
      .catch(() => null);
    if (!res) {
      return;
    }
    props.onOpenChange?.(false);
    const refusal = getOpenPollLimitRefusal(res);
    if (refusal) {
      showOpenPollLimit("reopen", refusal.usage);
      return;
    }
    if (res.ok && res.notificationsFailed) {
      toast.error(
        t("reopenScheduledPollNotifyFailed", {
          defaultValue:
            "The poll was reopened, but participants couldn't be emailed.",
        }),
      );
    }
  };
  return (
    <Dialog
      {...props}
      onOpenChange={(open) => {
        // A running action can't be canceled, so wait for its result.
        if (!reopenPoll.isPending) {
          props.onOpenChange?.(open);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans
              i18nKey="reopenScheduledPollDialogTitle"
              defaults="Reopen poll?"
            />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="reopenScheduledPollDialogDescription"
              defaults="The scheduled event will be canceled and participants will be able to change their responses again."
            />
          </DialogDescription>
        </DialogHeader>
        <NotifyCancellationField
          checked={notifyParticipants}
          onCheckedChange={setNotifyParticipants}
        />
        <DialogFooter>
          <Button
            disabled={reopenPoll.isPending}
            onClick={() => props.onOpenChange?.(false)}
          >
            <Trans i18nKey="cancel" defaults="Cancel" />
          </Button>
          <Button
            variant="primary"
            loading={reopenPoll.isPending}
            onClick={handleReopen}
          >
            <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
