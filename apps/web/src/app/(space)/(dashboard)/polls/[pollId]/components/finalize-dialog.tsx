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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { toast } from "@rallly/ui/sonner";
import { SuccessCheck, SuccessCheckIcon } from "@rallly/ui/success-check";
import { AlertTriangleIcon } from "lucide-react";
import React from "react";
import { primePayWall, usePayWallStore } from "@/features/billing/client";
import { PayWallDialog } from "@/features/billing/components/pay-wall-dialog";
import { CalendarSelect } from "@/features/calendars/components/calendar-select";
import { bookPollAction } from "@/features/poll/actions";
import { useParticipants, usePoll } from "@/features/poll/client";
import { CalendarEventFailedText } from "@/features/poll/components/calendar-event-failed-text";
import type { NotifyMode } from "@/features/poll/components/finalize-poll-dialog";
import {
  NotifyField,
  PickedDateText,
  SummaryStep,
  useNotifyRequest,
} from "@/features/poll/components/finalize-poll-dialog";
import { GuestListField } from "@/features/poll/components/guest-list-field";
import type { PollCalendar } from "@/features/poll/types";
import {
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { isActionFailedError, useSafeAction } from "@/lib/safe-action/client";

// Stands for the owner's default calendar where someone else finalizes, who
// doesn't get to see which one it is.
const OWNER_DEFAULT = "owner-default";

/**
 * Finalizes the poll on a date already picked: a summary of what the event
 * carries, then the calendar to add it to and who to invite.
 */
export function FinalizeDialog({
  optionId,
  calendar,
  ...props
}: DialogProps & { optionId: string; calendar: PollCalendar }) {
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
          calendar={calendar}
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
  calendar,
  done,
  onDone,
  onClose,
}: {
  optionId: string;
  calendar: PollCalendar;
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
  const canPickCalendar = calendar.isOwner
    ? calendar.accounts.length > 0
    : calendar.hasDefault;
  const [calendarId, setCalendarId] = React.useState(
    calendar.isOwner
      ? calendar.defaultCalendarId
      : calendar.hasDefault
        ? OWNER_DEFAULT
        : null,
  );
  const googleSendsInvites =
    calendarId !== null && calendar.sendsInvites && notifyRequest.count > 0;
  const [showGuestList, setShowGuestList] = React.useState(false);
  // One guest has no one else to see, and a poll that hides its participants
  // never shows them to each other here either.
  const canShowGuestList =
    googleSendsInvites &&
    notifyRequest.count >= 2 &&
    !poll.hideParticipants &&
    poll.resultsVisibility !== "never";
  const [skippedNotifications, setSkippedNotifications] = React.useState(0);
  const [calendarEvent, setCalendarEvent] = React.useState<
    "created" | "failed" | null
  >(null);

  const showFinalizeError = () =>
    toast.error(
      <Trans i18nKey="finalizePollError" defaults="Failed to finalize poll" />,
    );

  const finalize = useSafeAction(bookPollAction);

  // Handled at the call site, not in hook callbacks: the action refreshes the
  // page behind the dialog, which picks up the scheduled status. A refusal
  // (the last respondent left) can unmount this dialog in that refresh, and
  // useAction's callbacks do not run after an unmount.
  const handleFinalize = async (input: {
    pollId: string;
    optionId: string;
    notify: typeof notifyRequest.notify;
    showGuestList: boolean;
    calendarId: string | null | undefined;
  }) => {
    try {
      const data = await finalize.executeOrThrow(input);
      if (!data?.ok) {
        showFinalizeError();
        return;
      }
      setSkippedNotifications(data.skippedNotifications);
      setCalendarEvent(data.calendarEvent);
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
            {calendarEvent === "created" ? (
              <DialogDescription>
                {calendar.isOwner ? (
                  <Trans
                    i18nKey="finalizeCalendarCreated"
                    defaults="The event is in your Google Calendar."
                  />
                ) : (
                  <Trans
                    i18nKey="finalizeCalendarCreatedOwner"
                    defaults="The event is in the poll owner's Google Calendar."
                  />
                )}
              </DialogDescription>
            ) : null}
          </DialogHeader>
        </div>
        {calendarEvent === "failed" ? (
          <Alert variant="warning">
            <AlertTriangleIcon />
            <AlertDescription>
              <CalendarEventFailedText calendar={calendar} />
            </AlertDescription>
          </Alert>
        ) : null}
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
        <div className="grid gap-4 rounded-xl border border-card-border bg-card p-4">
          <SummaryStep option={option} showPendingLink />
        </div>
      </div>
      {canPickCalendar ? (
        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">
            <Trans i18nKey="finalizeAddToCalendar" defaults="Add to calendar" />
          </h3>
          <CalendarField
            calendar={calendar}
            value={calendarId}
            onValueChange={setCalendarId}
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-3">
        <h3 className="font-medium text-sm">
          <Trans i18nKey="finalizeInvites" defaults="Invites" />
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
              i18nKey="finalizeNoOneToInvite"
              defaults="No one has responded, so there's no one to invite."
            />
          </p>
        )}
        {googleSendsInvites ? (
          <p className="text-muted-foreground text-sm">
            <Trans
              i18nKey="finalizeGoogleSendsInvites"
              defaults="Google Calendar sends the invites."
            />
          </p>
        ) : null}
        {canShowGuestList ? (
          <GuestListField
            checked={showGuestList}
            onCheckedChange={setShowGuestList}
          />
        ) : null}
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
              showGuestList: canShowGuestList && showGuestList,
              calendarId:
                !canPickCalendar || calendarId === OWNER_DEFAULT
                  ? undefined
                  : calendarId,
            });
          }}
        >
          <Trans
            i18nKey="finalizeAndInvite"
            defaults="{count, plural, =0 {Finalize} one {Finalize and invite # participant} other {Finalize and invite # participants}}"
            values={{ count: notifyRequest.count }}
          />
        </Button>
      </DialogFooter>
    </div>
  );
}

/** The calendar the event is added to, null for none. */
function CalendarField({
  calendar,
  value,
  onValueChange,
}: {
  calendar: PollCalendar;
  value: string | null;
  onValueChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const label = t("finalizeAddToCalendar", { defaultValue: "Add to calendar" });
  const noneLabel = (
    <Trans i18nKey="finalizeCalendarNone" defaults="Don't add to a calendar" />
  );
  if (calendar.isOwner) {
    return (
      <CalendarSelect
        className="w-full"
        aria-label={label}
        accounts={calendar.accounts}
        value={value}
        onValueChange={onValueChange}
        noneLabel={noneLabel}
      />
    );
  }
  const items = {
    [OWNER_DEFAULT]: (
      <Trans
        i18nKey="finalizeCalendarOwner"
        defaults="Poll owner's Google Calendar"
      />
    ),
    none: noneLabel,
  };
  return (
    <Select
      items={items}
      value={value ?? "none"}
      onValueChange={(next) =>
        onValueChange(next === OWNER_DEFAULT ? OWNER_DEFAULT : null)
      }
    >
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={OWNER_DEFAULT}>{items[OWNER_DEFAULT]}</SelectItem>
        <SelectItem value="none">{items.none}</SelectItem>
      </SelectContent>
    </Select>
  );
}
