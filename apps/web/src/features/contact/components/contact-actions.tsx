"use client";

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
  const addToGroup = useSafeAction(addContactsToGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const removeFromGroup = useSafeAction(removeContactsFromGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });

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

  const deleteContact = useSafeAction(deleteContactAction, {
    invalidates: ["polls.invites.suggestions"],
  });

  const handleDelete = () => {
    toast.promise(
      deleteContact
        .executeOrThrow({ id: contact.id })
        .then(() => forget(contact.id)),
      {
        loading: t("loading", { defaultValue: "Loading..." }),
        success: t("contactDeleted", { defaultValue: "Contact deleted" }),
      },
    );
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
      <AlertDialog {...deleteDialog.dialogProps}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans i18nKey="deleteContact" defaults="Delete contact" />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="deleteContactConfirmation"
                defaults="Delete {contact} from this space's contacts? Polls they were invited to are not affected."
                values={{ contact: contact.name }}
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={deleteContact.isPending}
              onClick={handleDelete}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
