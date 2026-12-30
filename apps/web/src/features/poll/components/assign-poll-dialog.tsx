"use client";

import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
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
import { assignPollAction } from "@/features/poll/actions";
import type { MemberDTO } from "@/features/space/member/types";
import { useAuthedUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export type PollAssignee = Pick<
  MemberDTO,
  "userId" | "name" | "image" | "isOwner"
>;

function AssigneeLabel({ name, image }: PollAssignee) {
  return (
    <span className="flex items-center gap-2">
      <OptimizedAvatarImage src={image} name={name} size="sm" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Makes a member of the space the organizer of a poll nobody is assigned to. */
export function AssignPollDialog({
  pollId,
  members,
  redirectTo,
  onAssigned,
  ...dialogProps
}: {
  pollId: string;
  members: PollAssignee[];
  /** Where to go when the poll now belongs to someone whose polls are private. */
  redirectTo?: "/polls";
  onAssigned?: () => void;
} & Pick<DialogProps, "open" | "onOpenChange">) {
  const { t } = useTranslation();
  const user = useAuthedUser();
  const isFree = useIsFree();
  // Only the owner's membership is effective in a free space
  const assignees = members.filter((member) => !isFree || member.isOwner);
  const [userId, setUserId] = React.useState(user.id);
  const assignPoll = useSafeAction(assignPollAction, {
    invalidates: ["search"],
  });

  // Settled here, not in a hook callback: the action refreshes the list,
  // which can unmount this dialog before a callback would run.
  const handleAssign = async () => {
    const assigned = () => {
      dialogProps.onOpenChange?.(false);
      onAssigned?.();
      toast.success(t("pollAssigned", { defaultValue: "Poll assigned" }));
    };
    try {
      const result = await assignPoll.executeOrThrow({
        pollId,
        userId,
        redirectTo,
      });
      if (result?.ok) {
        assigned();
        return;
      }
      toast.error(
        result?.reason === "notUnassigned"
          ? t("assignPollNotUnassigned", {
              defaultValue: "This poll is no longer unassigned.",
            })
          : t("assignPollMemberUnavailable", {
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
          <DialogTitle>
            <Trans i18nKey="assignPoll" defaults="Assign poll" />
          </DialogTitle>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="assign-poll-member">
            <Trans i18nKey="assignPollMember" defaults="Assign to" />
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
            <SelectTrigger id="assign-poll-member" className="w-full">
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
        <DialogPending when={assignPoll.isPending} />
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <Button
            variant="primary"
            loading={assignPoll.isPending}
            onClick={handleAssign}
          >
            <Trans i18nKey="assign" defaults="Assign" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
