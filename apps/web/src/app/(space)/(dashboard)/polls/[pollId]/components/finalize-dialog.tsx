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
import { Link } from "@/components/link";
import { Spinner } from "@/components/spinner";
import { primePayWall, usePayWallStore } from "@/features/billing/client";
import { PayWallDialog } from "@/features/billing/components/pay-wall-dialog";
import { isBusyDuring } from "@/features/calendars/busy-times/utils";
import { useBusyTimes } from "@/features/calendars/client";
import { BusyTimesProblemAlert } from "@/features/calendars/components/busy-times-problem-alert";
import { CalendarSelect } from "@/features/calendars/components/calendar-select";
import { bookPollAction } from "@/features/poll/actions";
import {
  useParticipants,
  usePoll,
  usePollTimeZone,
} from "@/features/poll/client";
import type { NotifyMode } from "@/features/poll/components/finalize-poll-dialog";
import {
  NotifyField,
  PickedDateText,
  SummaryStep,
  useNotifyRequest,
} from "@/features/poll/components/finalize-poll-dialog";
import { GuestListField } from "@/features/poll/components/guest-list-field";
import { getOptionPeriod } from "@/features/poll/schedule/utils";
import type { PollCalendar } from "@/features/poll/types";
import {
  getEventTimeZone,
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import { isActionFailedError, useSafeAction } from "@/lib/safe-action/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

/**
 * Finalizes the poll on a date already picked: a summary of what the event
 * carries, then the calendar to add it to and who to notify.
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

type OptionTime = { startTime: Date; duration: number };

/** Looks for the option's time in the calendars of the poll's owner. */
function useConflictCheck(option: OptionTime) {
  const poll = usePoll();
  const { user } = useUser();
  const { viewerTimeZone } = usePollTimeZone();
  // The zones finalizing uses. The dialog's own date time config has the zone
  // the poll is shown in, which is UTC when its times float.
  const ownerTimeZone =
    user?.timeZone ?? viewerTimeZone ?? getBrowserTimeZone();
  const period = getOptionPeriod({
    startTime: option.startTime,
    duration: option.duration,
    timeZone:
      option.duration > 0
        ? getEventTimeZone({ ...poll, ownerTimeZone })
        : poll.timeZone,
    viewerTimeZone: ownerTimeZone,
  });
  const { busyTimes, problem, isChecking } = useBusyTimes({
    ...period,
    timeZone: ownerTimeZone,
  });

  return { hasConflict: isBusyDuring(busyTimes, period), problem, isChecking };
}

/**
 * Says that conflicts are still being checked. It sits in the heading's row, so
 * the dialog keeps its height when the check ends.
 */
function ConflictCheckStatus({ option }: { option: OptionTime }) {
  const { isChecking } = useConflictCheck(option);
  return isChecking ? (
    <output className="flex items-center gap-2 text-muted-foreground text-sm">
      <Spinner className="size-4" />
      <Trans
        ns="app"
        i18nKey="finalizeCheckingCalendar"
        defaults="Checking your calendar"
      />
    </output>
  ) : null;
}

/**
 * Warns the poll's owner about a conflict in their calendars. It never blocks.
 */
function ConflictAlert({ option }: { option: OptionTime }) {
  const { hasConflict, problem } = useConflictCheck(option);

  return (
    <>
      {hasConflict ? (
        <Alert variant="warning">
          <AlertTriangleIcon />
          <AlertDescription>
            {option.duration === 0 ? (
              <Trans
                ns="app"
                i18nKey="finalizeConflictAllDay"
                defaults="Your calendar shows that you're busy on this date"
              />
            ) : (
              <Trans
                ns="app"
                i18nKey="finalizeConflict"
                defaults="Your calendar shows that you're busy at this time"
              />
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      {problem ? <BusyTimesProblemAlert problem={problem} /> : null}
    </>
  );
}

// Mounted fresh with each open, so every choice starts from its default.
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
  const { t } = useTranslation();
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
  // Finalizing refreshes the page, and a scheduled poll has nothing to pick.
  const showCalendarSelect =
    calendar.isOwner && (calendar.accounts.length > 0 || calendar.canConnect);
  const [calendarId, setCalendarId] = React.useState(
    calendar.defaultCalendarId,
  );
  const hasCalendarEvent = calendar.isOwner
    ? calendarId !== null
    : calendar.hasDefault;
  const [showGuestList, setShowGuestList] = React.useState(false);
  // One guest has no one else to see, and a poll that hides its participants
  // never shows them to each other here either.
  const canShowGuestList =
    hasCalendarEvent &&
    calendar.sendsInvites &&
    notifyRequest.count >= 2 &&
    !poll.hideParticipants &&
    poll.resultsVisibility !== "never";
  const [skippedNotifications, setSkippedNotifications] = React.useState(0);
  const [calendarNotice, setCalendarNotice] = React.useState<
    "failed" | "pending" | null
  >(null);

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
    showGuestList: boolean;
    calendarId?: string | null;
  }) => {
    try {
      const data = await finalize.executeOrThrow(input);
      if (!data?.ok) {
        showFinalizeError();
        return;
      }
      setSkippedNotifications(data.skippedNotifications);
      setCalendarNotice(
        calendar.isOwner && data.calendarEvent !== "created"
          ? data.calendarEvent
          : null,
      );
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
        {calendarNotice === "pending" ? (
          <Alert variant="warning">
            <AlertTriangleIcon />
            <AlertDescription>
              <Trans
                i18nKey="finalizeCalendarPending"
                defaults="We couldn't confirm that this event is in your Google Calendar. We'll keep checking."
              />
            </AlertDescription>
          </Alert>
        ) : null}
        {calendarNotice === "failed" ? (
          <Alert variant="warning">
            <AlertTriangleIcon />
            <AlertDescription>
              <Trans
                i18nKey="finalizeCalendarFailed"
                defaults="We couldn't add this event to your Google Calendar. Use the file in your confirmation email to add it yourself."
              />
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
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium text-sm">
            <Trans i18nKey="finalizeEventDetails" defaults="Event details" />
          </h3>
          {/* Without a calendar to check there is nothing to wait for. */}
          {calendar.isOwner && calendar.checksConflicts ? (
            <ConflictCheckStatus option={option} />
          ) : null}
        </div>
        <div className="rounded-xl border border-card-border bg-card p-4">
          <SummaryStep option={option} showPendingLink />
        </div>
        {/* The event is the owner's, whoever finalizes, and only they may see
            when they are busy. */}
        {calendar.isOwner ? <ConflictAlert option={option} /> : null}
      </div>
      {showCalendarSelect ? (
        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">
            <Trans i18nKey="addToCalendar" defaults="Add to calendar" />
          </h3>
          <CalendarSelect
            className="w-full"
            aria-label={t("addToCalendar", {
              defaultValue: "Add to calendar",
            })}
            accounts={calendar.accounts}
            value={calendarId}
            onValueChange={setCalendarId}
            noneLabel={
              <Trans
                i18nKey="finalizeCalendarNone"
                defaults="Don't add to a calendar"
              />
            }
          />
          {calendar.canConnect ? (
            <p className="text-muted-foreground text-sm">
              <Trans
                i18nKey="finalizeConnectCalendar"
                defaults="<a>Connect a calendar</a> to add this event automatically"
                components={{
                  a: (
                    <Link
                      href="/settings/calendars"
                      className="underline hover:text-foreground"
                      aria-disabled={finalize.isPending}
                      onClick={(event) => {
                        // Leaving now would hide what came of the booking.
                        if (finalize.isPending) {
                          event.preventDefault();
                          return;
                        }
                        posthog?.capture(
                          "poll_finalize:connect_calendar_click",
                          pollEventProperties({
                            pollId: poll.id,
                            spaceId: poll.spaceId,
                          }),
                        );
                      }}
                    />
                  ),
                }}
              />
            </p>
          ) : null}
        </div>
      ) : null}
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
              // What the select shows, "none" included. Left out, the event goes
              // to the owner's default.
              calendarId: showCalendarSelect ? calendarId : undefined,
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
