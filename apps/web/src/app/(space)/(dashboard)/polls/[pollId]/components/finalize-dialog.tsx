"use client";

import { posthog } from "@rallly/posthog/client";
import { Alert, AlertDescription } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { SuccessCheck, SuccessCheckIcon } from "@rallly/ui/success-check";
import { AlertTriangleIcon } from "lucide-react";
import React from "react";
import { primePayWall, usePayWallStore } from "@/features/billing/client";
import { PayWallDialog } from "@/features/billing/components/pay-wall-dialog";
import { bookPollAction } from "@/features/poll/actions";
import { useParticipants, usePoll } from "@/features/poll/client";
import type { NotifyMode } from "@/features/poll/components/finalize-poll-dialog";
import {
  NotifyField,
  PickedDateText,
  SummaryStep,
  useNotifyRequest,
} from "@/features/poll/components/finalize-poll-dialog";
import {
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import { Trans } from "@/i18n/client";
import { isActionFailedError, useSafeAction } from "@/lib/safe-action/client";

/**
 * Finalizes the poll on a date already picked: a summary of what the event
 * carries, then who to notify.
 */
export function FinalizeDialog({
  optionId,
  ...props
}: DialogProps & { optionId: string }) {
  const poll = usePoll();
  const [done, setDone] = React.useState(false);
  const onOpenChange = (open: boolean) => {
    if (!open && !done) {
      posthog?.capture("poll_finalize:dialog_dismiss", {
        ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
      });
    }
    props.onOpenChange?.(open);
  };
  return (
    <Dialog
      {...props}
      onOpenChange={onOpenChange}
      // Reset once the close animation ends, so the closing dialog keeps
      // showing what it was on.
      onOpenChangeComplete={(open) => {
        if (!open) {
          setDone(false);
        }
      }}
    >
      <DialogContent className="w-auto sm:max-w-none">
        <FinalizeContent
          optionId={optionId}
          done={done}
          onDone={() => setDone(true)}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

// Mounted fresh with each open, so the notify choice starts from everyone.
function FinalizeContent({
  optionId,
  done,
  onDone,
  onClose,
}: {
  optionId: string;
  done: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const poll = usePoll();
  const { participants } = useParticipants();
  // The pay wall nests inside the dialog so it stacks above it.
  const payWall = useDialog();
  const payWallPricing = usePayWallStore((state) => state.pricing);
  const option = React.useMemo(
    () =>
      rankOptionsByPopularity({ options: poll.options, participants }).find(
        (o) => o.id === optionId,
      ),
    [poll.options, participants, optionId],
  );
  const [notifyMode, setNotifyMode] = React.useState<NotifyMode>("all");
  const [notifyIds, setNotifyIds] = React.useState(() => new Set<string>());
  const notifyRequest = useNotifyRequest({
    mode: notifyMode,
    selectedIds: notifyIds,
  });
  const [skippedNotifications, setSkippedNotifications] = React.useState(0);

  const showFinalizeError = () =>
    toast.error(
      <Trans i18nKey="finalizePollError" defaults="Failed to finalize poll" />,
    );

  const finalize = useSafeAction(bookPollAction, { invalidates: ["search"] });

  // Handled at the call site, not in hook callbacks: the action refreshes the
  // page behind the dialog, which picks up the scheduled status. A refusal
  // (the last respondent left) can unmount this dialog in that refresh, and
  // useAction's callbacks do not run after an unmount.
  const handleFinalize = async (input: {
    pollId: string;
    optionId: string;
    notify: typeof notifyRequest.notify;
  }) => {
    try {
      const data = await finalize.executeOrThrow(input);
      if (!data?.ok) {
        showFinalizeError();
        return;
      }
      setSkippedNotifications(data.skippedNotifications);
      onDone();
    } catch (error) {
      const code = isActionFailedError(error) ? error.serverError : undefined;
      if (code === "PAYMENT_REQUIRED") {
        primePayWall({
          from: "finalize-dialog",
          action: "finalize",
          pollId: poll.id,
        });
        payWall.trigger();
        return;
      }
      // useSafeAction has already shown a message with the remedy.
      if (typeof code === "string" && code.startsWith("CONFERENCING_")) {
        return;
      }
      showFinalizeError();
    }
  };

  if (!option) {
    return null;
  }

  if (done) {
    return (
      <div className="grid w-[calc(100vw-4rem)] gap-4 sm:w-[26rem]">
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <SuccessCheck state="in">
            <SuccessCheckIcon />
          </SuccessCheck>
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="finalizeSuccessTitle" defaults="Date scheduled" />
            </DialogTitle>
            <DialogDescription>
              <PickedDateText option={option} />
            </DialogDescription>
          </DialogHeader>
        </div>
        {skippedNotifications > 0 ? (
          <Alert variant="warning">
            <AlertTriangleIcon />
            <AlertDescription>
              <Trans
                i18nKey="finalizeNotifyBudgetSkipped"
                defaults="{count, plural, one {# participant wasn't emailed} other {# participants weren't emailed}} because this account reached its daily email limit. Share the poll link with them instead."
                values={{ count: skippedNotifications }}
              />
            </AlertDescription>
          </Alert>
        ) : null}
        <Button className="w-full" onClick={onClose}>
          <Trans i18nKey="backToPoll" defaults="Back to poll" />
        </Button>
      </div>
    );
  }

  return (
    // Marked as a dialog step, so the footer spans the dialog's edges.
    <div
      data-slot="dialog-step"
      className="grid w-[calc(100vw-4rem)] gap-6 sm:w-[32rem]"
    >
      <DialogHeader>
        <DialogTitle>
          <Trans i18nKey="finalizePoll" defaults="Finalize poll" />
        </DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <h3 className="font-medium text-sm">
          <Trans i18nKey="finalizeEventDetails" defaults="Event details" />
        </h3>
        <div className="rounded-xl border border-card-border bg-card p-4">
          <SummaryStep option={option} showPendingLink />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="font-medium text-sm">
          <Trans i18nKey="notifyParticipants" defaults="Notify participants" />
        </h3>
        {participants.length > 0 ? (
          <NotifyField
            compact
            optionId={option.id}
            mode={notifyMode}
            onModeChange={setNotifyMode}
            selectedIds={notifyIds}
            onSelectedIdsChange={setNotifyIds}
          />
        ) : (
          <p className="rounded-xl border border-card-border p-4 text-muted-foreground text-sm">
            <Trans
              i18nKey="finalizeDialogNoParticipants"
              defaults="No one has responded, so there's no one to notify."
            />
          </p>
        )}
      </div>
      <PayWallDialog
        pricing={payWallPricing}
        isOpen={payWall.dialogProps.open}
        onOpenChange={payWall.dialogProps.onOpenChange}
      />
      <DialogPending when={finalize.isPending} />
      <DialogFooter>
        <Button disabled={finalize.isPending} onClick={onClose}>
          <Trans i18nKey="cancel" defaults="Cancel" />
        </Button>
        <Button
          variant="primary"
          loading={finalize.isPending}
          onClick={() => {
            handleFinalize({
              pollId: poll.id,
              optionId: option.id,
              notify: notifyRequest.notify,
            });
          }}
        >
          <Trans
            i18nKey="finalizeAndNotify"
            defaults="{count, plural, =0 {Finalize} one {Finalize and notify # participant} other {Finalize and notify # participants}}"
            values={{ count: notifyRequest.count }}
          />
        </Button>
      </DialogFooter>
    </div>
  );
}
