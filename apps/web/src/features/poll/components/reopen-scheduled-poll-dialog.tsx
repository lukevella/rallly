"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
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
import { useMutation } from "@tanstack/react-query";
import React from "react";
import { reopenPollAction } from "@/features/poll/actions";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import { NotifyCancellationField } from "@/features/scheduled-event/components/notify-cancellation-field";
import { Trans, useTranslation } from "@/i18n/client";

/** Reopens a scheduled poll, which cancels its event. */
export function ReopenScheduledPollDialog({
  pollId,
  ...props
}: DialogProps & { pollId: string }) {
  const { t } = useTranslation();
  const [notifyParticipants, setNotifyParticipants] = React.useState(true);
  // The action refreshes the server rendered page, so the new status shows.
  const reopenPoll = useMutation(
    mutationOptions(reopenPollAction, {
      onSuccess: (res) => {
        props.onOpenChange?.(false);
        if (!res) {
          return;
        }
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
      },
    }),
  );
  return (
    <Dialog {...props}>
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
          <Button onClick={() => props.onOpenChange?.(false)}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </Button>
          <Button
            variant="primary"
            loading={reopenPoll.isPending}
            onClick={() => reopenPoll.mutate({ pollId, notifyParticipants })}
          >
            <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
