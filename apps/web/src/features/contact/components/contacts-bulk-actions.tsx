"use client";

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
import { FolderMinusIcon, FolderPlusIcon, PlusIcon } from "lucide-react";
import { useListSelection } from "@/components/list-selection";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { useContactsNavigation, useGetContactSelection } from "../client";
import {
  addContactsToGroupAction,
  removeContactsFromGroupAction,
} from "../group/actions";
import { ContactGroupFormDialog } from "../group/components/contact-group-form-dialog";
import { CONTACT_GROUP_MAX_CONTACTS } from "../group/constants";
import type { ContactGroupDTO } from "../group/types";
import { ContactsBulkDelete } from "./contacts-bulk-delete";

/** What can be done with the ticked contacts. */
export function ContactsBulkActions({
  spaceId,
  query,
  groupIds,
  groups,
  total,
  asOf,
  shared,
}: {
  spaceId: string;
  query?: string;
  /** The groups the list is filtered by. */
  groupIds?: string[];
  /** Every group in the space. */
  groups: ContactGroupDTO[];
  total: number;
  asOf: Date;
  /** Whether the list covers every member's contacts. */
  shared: boolean;
}) {
  const { t } = useTranslation();
  const { isNavigating } = useContactsNavigation();
  const { clear } = useListSelection();
  const getSelection = useGetContactSelection({
    query,
    groupIds,
    asOf,
    shared,
  });
  // With several groups there is no telling which one to leave.
  const group =
    groupIds?.length === 1
      ? groups.find(({ id }) => id === groupIds[0])
      : undefined;
  const newGroupDialog = useDialog();
  const addToGroup = useSafeAction(addContactsToGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const removeFromGroup = useSafeAction(removeContactsFromGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const isPending = addToGroup.isPending || removeFromGroup.isPending;
  const otherGroups = groups.filter(({ id }) => id !== group?.id);

  const showFailure = (
    reason: "space_changed" | "not_found" | "group_full",
  ) => {
    toast.error(
      reason === "not_found"
        ? t("contactGroupNotFound", {
            defaultValue: "This group no longer exists",
          })
        : reason === "group_full"
          ? t("contactGroupFull", {
              defaultValue: "A group can have up to {max, number} contacts",
              max: CONTACT_GROUP_MAX_CONTACTS,
            })
          : t("contactGroupSpaceChanged", {
              defaultValue:
                "You switched to another space. Nothing was changed.",
            }),
    );
  };

  const add = async (target: ContactGroupDTO) => {
    const selection = getSelection();
    if (!selection) {
      return;
    }
    try {
      const result = await addToGroup.executeOrThrow({
        spaceId,
        groupId: target.id,
        selection,
      });
      if (!result.ok) {
        showFailure(result.reason);
        return;
      }
      clear();
      toast.success(
        t("contactsAddedToGroup", {
          defaultValue:
            "{count, plural, =0 {Already in {group}} one {# contact added to {group}} other {# contacts added to {group}}}",
          count: result.count,
          group: target.name,
        }),
      );
    } catch {
      // useSafeAction reports the error
    }
  };

  const remove = async (current: ContactGroupDTO) => {
    const selection = getSelection();
    if (!selection) {
      return;
    }
    try {
      const result = await removeFromGroup.executeOrThrow({
        spaceId,
        groupId: current.id,
        selection,
      });
      if (!result.ok) {
        showFailure(result.reason);
        return;
      }
      clear();
      toast.success(
        t("contactsRemovedFromGroup", {
          defaultValue:
            "{count, plural, one {# contact removed from {group}} other {# contacts removed from {group}}}",
          count: result.count,
          group: current.name,
        }),
      );
    } catch {
      // useSafeAction reports the error
    }
  };

  return (
    <>
      <ContactsBulkDelete
        spaceId={spaceId}
        query={query}
        groupIds={groupIds}
        total={total}
        asOf={asOf}
        shared={shared}
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="actionBar"
                disabled={isNavigating || isPending}
              />
            }
          >
            <FolderPlusIcon />
            <Trans i18nKey="addToGroup" defaults="Add to group" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-(--available-height) overflow-y-auto max-sm:w-(--anchor-width) sm:max-w-64">
            {otherGroups.map((target) => (
              <DropdownMenuItem key={target.id} onClick={() => add(target)}>
                <span className="truncate">{target.name}</span>
              </DropdownMenuItem>
            ))}
            {otherGroups.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem onClick={() => newGroupDialog.trigger()}>
              <PlusIcon />
              <Trans i18nKey="newContactGroup" defaults="New group" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {group ? (
          <Button
            variant="actionBar"
            disabled={isNavigating || isPending}
            onClick={() => remove(group)}
          >
            <FolderMinusIcon />
            <Trans i18nKey="removeFromGroup" defaults="Remove from group" />
          </Button>
        ) : null}
      </ContactsBulkDelete>
      {/* Outside the bar, which unmounts when the selection clears */}
      <ContactGroupFormDialog
        {...newGroupDialog.dialogProps}
        spaceId={spaceId}
        getSelection={getSelection}
        onCreated={clear}
      />
    </>
  );
}
