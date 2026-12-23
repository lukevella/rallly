"use client";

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
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { deleteContactGroupAction } from "../actions";
import { ContactGroupFormDialog } from "./contact-group-form-dialog";

/** Renames or deletes a group. */
export function ContactGroupActions({
  spaceId,
  group,
}: {
  spaceId: string;
  group: { id: string; name: string };
}) {
  const { t } = useTranslation();
  const renameDialog = useDialog();
  const deleteDialog = useDialog();
  const deleteGroup = useSafeAction(deleteContactGroupAction);

  // Settled at the call site, not in a hook callback: deleting the group can
  // unmount this component before a hook callback would run.
  const handleDelete = async () => {
    const id = toast.loading(<Trans i18nKey="loading" defaults="Loading..." />);
    try {
      const result = await deleteGroup.executeOrThrow({
        spaceId,
        id: group.id,
      });
      if (!result.ok && result.reason === "space_changed") {
        toast.error(
          t("contactGroupSpaceChanged", {
            defaultValue: "You switched to another space. Nothing was changed.",
          }),
          { id },
        );
        return;
      }
      toast.success(
        t("contactGroupDeleted", { defaultValue: "Group deleted" }),
        { id },
      );
    } catch {
      // useSafeAction reports the error
      toast.dismiss(id);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("moreOptions", { defaultValue: "More options" })}
            />
          }
        >
          <MoreHorizontalIcon className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => renameDialog.trigger()}>
            <PencilIcon />
            <Trans i18nKey="renameContactGroup" defaults="Rename group" />
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <Trash2Icon />
            <Trans i18nKey="deleteContactGroup" defaults="Delete group" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ContactGroupFormDialog
        {...renameDialog.dialogProps}
        spaceId={spaceId}
        group={group}
      />
      <Dialog {...deleteDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="deleteContactGroup" defaults="Delete group" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deleteContactGroupConfirmation"
                defaults="Delete {group}? The people in it stay in this space's contacts."
                values={{ group: group.name }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <DialogClose
              render={<Button variant="destructive" />}
              disabled={deleteGroup.isPending}
              onClick={handleDelete}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
