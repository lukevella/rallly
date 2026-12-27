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
import { MoreHorizontalIcon, ShieldIcon, UserIcon, XIcon } from "lucide-react";
import { changeMemberRoleAction } from "@/features/space/member/actions";
import type {
  MemberContentSummary,
  MemberDTO,
} from "@/features/space/member/types";
import type { MemberRole } from "@/features/space/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import type { RemovalRecipient } from "./remove-member-dialog";
import { RemoveMemberDialog } from "./remove-member-dialog";

export function MemberDropdownMenu({
  member,
  canUpdate,
  canDelete,
  contentSummary,
  recipients,
}: {
  member: MemberDTO;
  canUpdate: boolean;
  canDelete: boolean;
  contentSummary: MemberContentSummary;
  recipients: RemovalRecipient[];
}) {
  const removeMemberDialog = useDialog();
  const { t } = useTranslation();
  const changeMemberRole = useSafeAction(changeMemberRoleAction, {
    invalidates: ["search"],
  });

  const handleRoleChange = async (newRole: MemberRole) => {
    try {
      await changeMemberRole.executeOrThrow({
        memberId: member.id,
        role: newRole,
      });
    } catch {
      // useSafeAction reports the error
      return;
    }
    toast.success(
      t("roleChangedSuccess", {
        defaultValue: "Role changed successfully",
      }),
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
              className="size-8 rounded-control-sm"
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {member.role === "member" ? (
            <DropdownMenuItem
              onClick={() => handleRoleChange("admin")}
              disabled={!canUpdate}
            >
              <ShieldIcon className="size-4" />
              <Trans i18nKey="makeAdmin" defaults="Make admin" />
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() => handleRoleChange("member")}
              disabled={!canUpdate}
            >
              <UserIcon />
              <Trans i18nKey="makeMember" defaults="Make member" />
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              removeMemberDialog.trigger();
            }}
            disabled={!canDelete}
            variant="destructive"
          >
            <XIcon />
            <Trans i18nKey="removeMember" defaults="Remove member" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RemoveMemberDialog
        {...removeMemberDialog.dialogProps}
        memberId={member.id}
        memberName={member.name}
        summary={contentSummary}
        recipients={recipients}
      />
    </>
  );
}
