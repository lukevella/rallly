"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { FolderIcon, PlusIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import React from "react";
import { useListSelection } from "@/components/list-selection";
import { Trans, useTranslation } from "@/i18n/client";
import type { ContactListItem } from "../../types";
import {
  addContactsToGroupAction,
  removeContactsFromGroupAction,
} from "../actions";
import { CONTACT_GROUP_MAX_CONTACTS } from "../constants";
import type { ContactGroupDTO } from "../types";

/** The groups one contact is in, ticked and unticked from its menu. */
export function ContactGroupsSubmenu({
  contact,
  groups,
  spaceId,
  onNewGroup,
}: {
  contact: ContactListItem;
  groups: ContactGroupDTO[];
  spaceId: string;
  onNewGroup: () => void;
}) {
  const { t } = useTranslation();
  const viewedGroupIds = useSearchParams().getAll("group");
  const { forget } = useListSelection();
  const addToGroup = useMutation(mutationOptions(addContactsToGroupAction));
  const removeFromGroup = useMutation(
    mutationOptions(removeContactsFromGroupAction),
  );
  const [, startTransition] = React.useTransition();
  const [groupIds, setGroupId] = React.useOptimistic(
    contact.groups.map(({ id }) => id),
    (current, { id, checked }: { id: string; checked: boolean }) =>
      checked ? [...current, id] : current.filter((other) => other !== id),
  );

  const toggle = (groupId: string, checked: boolean) => {
    startTransition(async () => {
      setGroupId({ id: groupId, checked });
      const input = {
        spaceId,
        groupId,
        selection: { mode: "some" as const, ids: [contact.id] },
      };
      try {
        const result = checked
          ? await addToGroup.mutateAsync(input)
          : await removeFromGroup.mutateAsync(input);
        if (!result.ok) {
          toast.error(
            result.reason === "not_found"
              ? t("contactGroupNotFound", {
                  defaultValue: "This group no longer exists",
                })
              : result.reason === "group_full"
                ? t("contactGroupFull", {
                    defaultValue:
                      "A group can have up to {max, number} contacts",
                    max: CONTACT_GROUP_MAX_CONTACTS,
                  })
                : t("contactGroupSpaceChanged", {
                    defaultValue:
                      "You switched to another space. Nothing was changed.",
                  }),
          );
          return;
        }
        // In none of the filtered groups any more, the row leaves the list,
        // so it can't stay ticked.
        if (
          !checked &&
          viewedGroupIds.length > 0 &&
          !viewedGroupIds.some((id) => id !== groupId && groupIds.includes(id))
        ) {
          forget(contact.id);
        }
      } catch {
        // The mutation cache toasts the error
      }
    });
  };

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FolderIcon />
        <Trans i18nKey="contactGroups" defaults="Groups" />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-(--available-height) max-w-64 overflow-y-auto">
        {groups.map((group) => (
          <DropdownMenuCheckboxItem
            key={group.id}
            checked={groupIds.includes(group.id)}
            onCheckedChange={(checked) => toggle(group.id, checked)}
          >
            <span className="truncate">{group.name}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {groups.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onClick={onNewGroup}>
          <PlusIcon />
          <Trans i18nKey="newContactGroup" defaults="New group" />
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
