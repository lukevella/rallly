"use client";

import { subject } from "@casl/ability";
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
import { shareUrl } from "@rallly/utils/absolute-url";
import {
  CalendarPlusIcon,
  MoreHorizontalIcon,
  UserPlusIcon,
} from "lucide-react";
import React from "react";
import { CopyLinkButton } from "@/components/copy-link-button";
import { AddToCalendarMenuItems } from "@/features/calendars/components/add-to-calendar-menu-items";
import type { ScheduledEventStatus } from "@/features/scheduled-event/schema";
import { useSpace } from "@/features/space/client";
import { useAssignees } from "@/features/space/member/client";
import { AssignLabel } from "@/features/space/member/components/assign-member-dialog";
import type { Assignee } from "@/features/space/member/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { AssignEventDialog } from "./assign-event-dialog";
import { CancelEventDialog } from "./cancel-event-dialog";

// The list's columns are static, so the members reach the menus through context.
export const AssigneesContext = React.createContext<Assignee[]>([]);

export function ScheduledEventRowActions({
  eventId,
  status,
  creatorId,
}: {
  eventId: string;
  status: ScheduledEventStatus;
  creatorId: string | null;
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
  const members = React.useContext(AssigneesContext);
  const assignees = useAssignees({ members, currentUserId: creatorId });
  const canAssign =
    assignees.length > 0 &&
    getMemberAbility().can(
      "assign",
      subject("ScheduledEvent", { spaceId: space.id, userId: creatorId }),
    );
  const assignDialog = useDialog();
  const dialog = useDialog();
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
          {canAssign ? (
            <DropdownMenuItem onClick={() => assignDialog.trigger()}>
              <UserPlusIcon />
              <AssignLabel isAssigned={creatorId !== null} />
            </DropdownMenuItem>
          ) : null}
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
      {canAssign ? (
        <AssignEventDialog
          eventId={eventId}
          members={members}
          currentUserId={creatorId}
          {...assignDialog.dialogProps}
        />
      ) : null}
      <CancelEventDialog eventId={eventId} {...dialog.dialogProps} />
    </div>
  );
}
