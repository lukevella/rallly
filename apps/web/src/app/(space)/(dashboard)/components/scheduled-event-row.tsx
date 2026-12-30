"use client";

import { subject } from "@casl/ability";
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
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { shareUrl } from "@rallly/utils/absolute-url";
import { CalendarPlusIcon, MoreHorizontalIcon } from "lucide-react";
import React from "react";
import { CopyLinkButton } from "@/components/copy-link-button";
import { AddToCalendarMenuItems } from "@/features/calendars/components/add-to-calendar-menu-items";
import { NotifyCancellationField } from "@/features/scheduled-event/components/notify-cancellation-field";
import type { ScheduledEventStatus } from "@/features/scheduled-event/schema";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { cancelScheduledEventAction } from "../actions";

export function ScheduledEventRowActions({
  eventId,
  status,
  creatorId,
  alwaysNotifiesGuests,
}: {
  eventId: string;
  status: ScheduledEventStatus;
  creatorId: string;
  alwaysNotifiesGuests: boolean;
}) {
  const { t } = useTranslation();
  const isEventsEnabled = useFeatureFlag("events");
  const { data: space, getMemberAbility } = useSpace();
  const canCancel =
    status !== "canceled" &&
    getMemberAbility().can(
      "cancel",
      subject("ScheduledEvent", { spaceId: space.id, userId: creatorId }),
    );
  const dialog = useDialog();
  const [notifyParticipants, setNotifyParticipants] = React.useState(true);
  // The action refreshes the server rendered events list.
  const cancelEvent = useSafeAction(cancelScheduledEventAction, {
    invalidates: ["search"],
  });

  const handleCancelEvent = () => {
    toast.promise(cancelEvent.executeOrThrow({ eventId, notifyParticipants }), {
      loading: t("loading", { defaultValue: "Loading..." }),
      success: t("eventCanceled", { defaultValue: "Event canceled" }),
    });
  };

  return (
    <div className="relative z-10 flex items-center gap-x-1">
      {isEventsEnabled && (
        <CopyLinkButton
          href={shareUrl(`/e/${eventId}`)}
          className="size-8 rounded-control-sm"
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("moreOptions", {
                defaultValue: "More options",
              })}
              variant="ghost"
              size="icon"
              className="size-8 rounded-control-sm"
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CalendarPlusIcon />
              <Trans i18nKey="addToCalendar" defaults="Add to calendar" />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <AddToCalendarMenuItems eventId={eventId} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {canCancel && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => dialog.trigger()}
              >
                <Trans i18nKey="cancelEvent" defaults="Cancel event" />
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog {...dialog.dialogProps}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans i18nKey="cancelEvent" defaults="Cancel event" />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="cancelEventConfirmDescription"
                defaults="Are you sure you want to cancel this event?"
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <NotifyCancellationField
            alwaysNotifiesGuests={alwaysNotifiesGuests}
            checked={notifyParticipants}
            onCheckedChange={setNotifyParticipants}
          />
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="default" />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={cancelEvent.isPending}
              onClick={handleCancelEvent}
            >
              <Trans i18nKey="cancelEvent" defaults="Cancel event" />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
