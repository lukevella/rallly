"use client";

import { subject } from "@casl/ability";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import {
  MoreVerticalIcon,
  PencilIcon,
  Trash2Icon,
  UserPlusIcon,
} from "lucide-react";
import { useSpace } from "@/features/space/client";
import { useAssignees } from "@/features/space/member/client";
import { AssignLabel } from "@/features/space/member/components/assign-member-dialog";
import type { Assignee } from "@/features/space/member/types";
import { Trans, useTranslation } from "@/i18n/client";
import type { EventTypeDTO } from "../types";
import { AssignEventTypeDialog } from "./assign-event-type-dialog";
import { DeleteEventTypeDialog } from "./delete-event-type-dialog";
import { EditEventTypeDialog } from "./edit-event-type-dialog";

export function EventTypeActions({
  eventType,
  members,
}: {
  eventType: EventTypeDTO;
  members: Assignee[];
}) {
  const { t } = useTranslation();
  const editDialog = useDialog();
  const deleteDialog = useDialog();
  const assignDialog = useDialog();
  const { getMemberAbility } = useSpace();
  const assignees = useAssignees({
    members,
    currentUserId: eventType.hostId,
  });
  const canAssign =
    assignees.length > 0 &&
    getMemberAbility().can(
      "assign",
      subject("EventType", {
        spaceId: eventType.spaceId,
        hostId: eventType.hostId,
      }),
    );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("eventTypeActionsLabel", {
                defaultValue: "Event type actions",
              })}
              variant="ghost"
              size="icon"
            />
          }
        >
          <MoreVerticalIcon className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => editDialog.trigger()}>
            <PencilIcon className="size-4" />
            <Trans i18nKey="edit" defaults="Edit" />
          </DropdownMenuItem>
          {canAssign ? (
            <DropdownMenuItem onClick={() => assignDialog.trigger()}>
              <UserPlusIcon className="size-4" />
              <AssignLabel isAssigned={eventType.hostId !== null} />
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <Trash2Icon className="size-4" />
            <Trans i18nKey="delete" defaults="Delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditEventTypeDialog {...editDialog.dialogProps} eventType={eventType} />
      {canAssign ? (
        <AssignEventTypeDialog
          eventTypeId={eventType.id}
          members={members}
          currentUserId={eventType.hostId}
          {...assignDialog.dialogProps}
        />
      ) : null}
      <DeleteEventTypeDialog
        {...deleteDialog.dialogProps}
        eventTypeId={eventType.id}
        eventTypeName={eventType.name}
      />
    </>
  );
}
