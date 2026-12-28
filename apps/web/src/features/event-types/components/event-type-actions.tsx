"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { MoreVerticalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import type { EventTypeDTO } from "../types";
import { DeleteEventTypeDialog } from "./delete-event-type-dialog";
import { EditEventTypeDialog } from "./edit-event-type-dialog";

export function EventTypeActions({ eventType }: { eventType: EventTypeDTO }) {
  const { t } = useTranslation();
  const editDialog = useDialog();
  const deleteDialog = useDialog();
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
      <DeleteEventTypeDialog
        {...deleteDialog.dialogProps}
        eventTypeId={eventType.id}
        eventTypeName={eventType.name}
      />
    </>
  );
}
