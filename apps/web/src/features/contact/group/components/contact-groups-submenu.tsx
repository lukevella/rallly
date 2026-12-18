"use client";

import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { FolderIcon, PlusIcon } from "lucide-react";
import React from "react";
import { Trans, useTranslation } from "@/i18n/client";
import { CONTACT_GROUP_MAX_CONTACTS } from "../constants";
import type { ContactGroupDTO } from "../types";

type ToggleResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "not_found"
        | "group_not_found"
        | "group_full"
        | "space_changed"
        | "participant_not_found";
    };

function applyChange(
  groupIds: string[],
  { id, checked }: { id: string; checked: boolean },
) {
  return checked ? [...groupIds, id] : groupIds.filter((other) => other !== id);
}

/** The groups one person is in, ticked and unticked from their menu. */
export function ContactGroupsSubmenu({
  label,
  groups,
  groupIds: savedGroupIds,
  onToggle,
  onNewGroup,
}: {
  label: React.ReactNode;
  /** Every group in the space. */
  groups: ContactGroupDTO[];
  /** The ones they are in. */
  groupIds: string[];
  /** Saves the change. A rejection is already reported to the user. */
  onToggle: (change: {
    groupId: string;
    checked: boolean;
    /** The groups they are in after it. */
    groupIds: string[];
  }) => Promise<ToggleResult>;
  onNewGroup: () => void;
}) {
  const { t } = useTranslation();
  const [, startTransition] = React.useTransition();
  const [groupIds, setGroupId] = React.useOptimistic(
    savedGroupIds,
    applyChange,
  );

  const showError = (
    reason: Extract<ToggleResult, { ok: false }>["reason"],
  ) => {
    switch (reason) {
      case "group_full":
        toast.error(
          t("contactGroupFull", {
            defaultValue: "A group can have up to {max, number} contacts",
            max: CONTACT_GROUP_MAX_CONTACTS,
          }),
        );
        return;
      case "space_changed":
        toast.error(
          t("contactGroupSpaceChanged", {
            defaultValue: "You switched to another space. Nothing was changed.",
          }),
        );
        return;
      case "participant_not_found":
        toast.error(
          t("participantNotFound", {
            defaultValue: "This response no longer exists",
          }),
        );
        return;
      default:
        toast.error(
          t("contactGroupNotFound", {
            defaultValue: "This group no longer exists",
          }),
        );
    }
  };

  const toggle = (groupId: string, checked: boolean) => {
    startTransition(async () => {
      setGroupId({ id: groupId, checked });
      try {
        const result = await onToggle({
          groupId,
          checked,
          groupIds: applyChange(groupIds, { id: groupId, checked }),
        });
        if (!result.ok) {
          showError(result.reason);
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
        {label}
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
