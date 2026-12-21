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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useListSelection } from "@/components/list-selection";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { deleteContactAction } from "../actions";
import {
  addContactsToGroupAction,
  removeContactsFromGroupAction,
} from "../group/actions";
import { ContactGroupFormDialog } from "../group/components/contact-group-form-dialog";
import { ContactGroupsSubmenu } from "../group/components/contact-groups-submenu";
import type { ContactGroupDTO } from "../group/types";
import type { ContactListItem } from "../types";
import { ContactFormDialog } from "./contact-form-dialog";

export function ContactActions({
  contact,
  groups,
  spaceId,
}: {
  contact: ContactListItem;
  /** Every group in the space. */
  groups: ContactGroupDTO[];
  spaceId: string;
}) {
  const { t } = useTranslation();
  const { forget } = useListSelection();
  const editDialog = useDialog();
  const newGroupDialog = useDialog();
  const deleteDialog = useDialog();
  const viewedGroupIds = useSearchParams().getAll("group");
  const addToGroup = useSafeAction(addContactsToGroupAction);
  const removeFromGroup = useSafeAction(removeContactsFromGroupAction);

  const toggleGroup = async ({
    groupId,
    checked,
    groupIds,
  }: {
    groupId: string;
    checked: boolean;
    groupIds: string[];
  }) => {
    const input = {
      spaceId,
      groupId,
      selection: { mode: "some" as const, ids: [contact.id] },
    };
    if (checked) {
      return addToGroup.executeOrThrow(input);
    }
    const result = await removeFromGroup.executeOrThrow(input);
    // In none of the filtered groups any more, the row leaves the list, so it
    // can't stay ticked.
    if (
      result.ok &&
      viewedGroupIds.length > 0 &&
      !viewedGroupIds.some((id) => groupIds.includes(id))
    ) {
      forget(contact.id);
    }
    return result;
  };

  const deleteContact = useSafeAction(deleteContactAction);

  // Handled at the call site, not in hook callbacks: the deleted row (and
  // this component with it) can unmount before the hook's callbacks run.
  const handleDelete = async () => {
    try {
      await deleteContact.executeOrThrow({ id: contact.id });
      forget(contact.id);
      toast.success(t("contactDeleted", { defaultValue: "Contact deleted" }));
    } catch {
      // useSafeAction reports the error
    } finally {
      deleteDialog.dismiss();
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("moreOptions", { defaultValue: "More options" })}
              variant="ghost"
              size="icon"
            />
          }
        >
          <MoreHorizontalIcon className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => editDialog.trigger()}>
            <PencilIcon />
            <Trans i18nKey="edit" defaults="Edit" />
          </DropdownMenuItem>
          <ContactGroupsSubmenu
            label={<Trans i18nKey="contactGroups" defaults="Groups" />}
            groups={groups}
            groupIds={contact.groups.map(({ id }) => id)}
            onToggle={toggleGroup}
            onNewGroup={() => newGroupDialog.trigger()}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <Trash2Icon />
            <Trans i18nKey="delete" defaults="Delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ContactFormDialog
        {...editDialog.dialogProps}
        spaceId={spaceId}
        contact={contact}
      />
      <ContactGroupFormDialog
        {...newGroupDialog.dialogProps}
        spaceId={spaceId}
        getSelection={() => ({ mode: "some", ids: [contact.id] })}
      />
      <Dialog {...deleteDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="deleteContact" defaults="Delete contact" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deleteContactConfirmation"
                defaults="Delete {contact} from this space's contacts? Polls they were invited to are not affected."
                values={{ contact: contact.name }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              loading={deleteContact.isPending}
              onClick={handleDelete}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
