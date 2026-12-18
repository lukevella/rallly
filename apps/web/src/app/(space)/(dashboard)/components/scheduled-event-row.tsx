"use client";

import { subject } from "@casl/ability";
import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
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
import { shortUrl } from "@rallly/utils/absolute-url";
import { useMutation } from "@tanstack/react-query";
import { CalendarPlusIcon, MoreHorizontalIcon } from "lucide-react";
import React from "react";
import { CopyLinkButton } from "@/components/copy-link-button";
import { AddToCalendarMenuItems } from "@/features/calendars/components/add-to-calendar-menu-items";
import { NotifyCancellationField } from "@/features/scheduled-event/components/notify-cancellation-field";
import type { ScheduledEventStatus } from "@/features/scheduled-event/schema";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { cancelScheduledEventAction } from "../actions";

export function ScheduledEventRowActions({
  eventId,
  status,
  creatorId,
}: {
  eventId: string;
  status: ScheduledEventStatus;
  creatorId: string;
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
  const cancelEvent = useMutation(
    mutationOptions(cancelScheduledEventAction, {
      onSuccess: () => {
        dialog.dismiss();
      },
    }),
  );

  return (
    <div className="relative z-10 flex items-center gap-x-1">
      {isEventsEnabled && (
        <CopyLinkButton
          href={shortUrl(`/e/${eventId}`)}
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
      <Dialog {...dialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="cancelEvent" defaults="Cancel event" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="cancelEventConfirmDescription"
                defaults="Are you sure you want to cancel this event?"
              />
            </DialogDescription>
          </DialogHeader>
          <NotifyCancellationField
            checked={notifyParticipants}
            onCheckedChange={setNotifyParticipants}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="default" />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              loading={cancelEvent.isPending}
              onClick={() =>
                cancelEvent.mutate({
                  eventId,
                  notifyParticipants,
                })
              }
            >
              <Trans i18nKey="cancelEvent" defaults="Cancel event" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
