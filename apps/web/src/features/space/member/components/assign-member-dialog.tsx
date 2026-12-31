"use client";

import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
} from "@rallly/ui/dialog";
import { Field, FieldLabel } from "@rallly/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { toast } from "@rallly/ui/sonner";
import { isNavigationError } from "next-safe-action";
import React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { useIsFree } from "@/features/billing/client";
import type { MemberDTO } from "@/features/space/member/types";
import { useAuthedUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";

export type Assignee = Pick<MemberDTO, "userId" | "name" | "image" | "isOwner">;

function AssigneeLabel({ name, image }: Assignee) {
  return (
    <span className="flex items-center gap-2">
      <OptimizedAvatarImage src={image} name={name} size="sm" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** What the assign actions return. */
type AssignResult =
  | { ok: true }
  | { ok: false; reason: "ownerChanged" | "memberUnavailable" };

/** The members who can take over something from its current owner, if any. */
export function useAssignees({
  members,
  currentUserId,
}: {
  members: Assignee[];
  currentUserId: string | null;
}) {
  const isFree = useIsFree();
  return members.filter(
    (member) =>
      member.userId !== currentUserId &&
      // Only the owner's membership is effective in a free space
      (!isFree || member.isOwner),
  );
}

/** The action's name, on the menu items and the dialog's button. */
export function AssignLabel({ isAssigned }: { isAssigned: boolean }) {
  return isAssigned ? (
    <Trans i18nKey="reassign" defaults="Reassign" />
  ) : (
    <Trans i18nKey="assign" defaults="Assign" />
  );
}

/** Picks the member who takes over something, from its owner if it has one. */
export function AssignMemberDialog({
  title,
  description,
  members,
  currentUserId,
  assign,
  isPending,
  assignedMessage,
  onAssigned,
  ...dialogProps
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  members: Assignee[];
  /** Who it is assigned to now, null for nobody. */
  currentUserId: string | null;
  /** Runs the action. A rejection has been reported already. */
  assign: (userId: string) => Promise<AssignResult | undefined>;
  isPending: boolean;
  assignedMessage: string;
  onAssigned?: () => void;
} & Pick<DialogProps, "open" | "onOpenChange">) {
  const { t } = useTranslation();
  const user = useAuthedUser();
  const assignees = useAssignees({ members, currentUserId });
  const [selectedUserId, setUserId] = React.useState(user.id);
  // The choice stops being one when it becomes the owner behind the dialog
  const userId = (
    assignees.find((member) => member.userId === selectedUserId) ?? assignees[0]
  )?.userId;

  // Settled here, not in a hook callback: the action refreshes the list,
  // which can unmount this dialog before a callback would run.
  const handleAssign = async () => {
    if (!userId) {
      return;
    }
    const assigned = () => {
      dialogProps.onOpenChange?.(false);
      onAssigned?.();
      toast.success(assignedMessage);
    };
    try {
      const result = await assign(userId);
      if (result?.ok) {
        assigned();
        return;
      }
      toast.error(
        result?.reason === "ownerChanged"
          ? t("assignOwnerChanged", {
              defaultValue:
                "Someone else has just reassigned this. Check who has it now.",
            })
          : t("assignMemberUnavailable", {
              defaultValue:
                "This person is no longer a member of the space. Choose someone else.",
            }),
      );
    } catch (error) {
      // A redirect means it worked; useSafeAction reports any other error
      if (isNavigationError(error)) {
        assigned();
      }
    }
  };

  return (
    <Dialog {...dialogProps}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="assign-member">
            <Trans i18nKey="assignTo" defaults="Assign to" />
          </FieldLabel>
          <Select
            items={Object.fromEntries(
              assignees.map((member) => [
                member.userId,
                <AssigneeLabel key={member.userId} {...member} />,
              ]),
            )}
            value={userId}
            onValueChange={(value) => {
              if (value) {
                setUserId(value);
              }
            }}
          >
            <SelectTrigger id="assign-member" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {assignees.map((member) => (
                <SelectItem key={member.userId} value={member.userId}>
                  <AssigneeLabel {...member} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <DialogPending when={isPending} />
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <Button variant="primary" loading={isPending} onClick={handleAssign}>
            <AssignLabel isAssigned={currentUserId !== null} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
