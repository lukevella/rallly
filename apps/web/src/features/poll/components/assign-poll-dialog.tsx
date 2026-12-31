"use client";

import { assignPollAction } from "@/features/poll/actions";
import { AssignMemberDialog } from "@/features/space/member/components/assign-member-dialog";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Makes a member of the space the organizer of a poll nobody is assigned to. */
export function AssignPollDialog({
  pollId,
  redirectTo,
  ...props
}: {
  pollId: string;
  /** Where to go when the poll now belongs to someone whose polls are private. */
  redirectTo?: "/polls";
} & Pick<
  React.ComponentProps<typeof AssignMemberDialog>,
  "members" | "onAssigned" | "open" | "onOpenChange"
>) {
  const { t } = useTranslation();
  const assignPoll = useSafeAction(assignPollAction, {
    invalidates: ["search"],
  });

  return (
    <AssignMemberDialog
      title={<Trans i18nKey="assignPoll" defaults="Assign poll" />}
      assign={(userId) =>
        assignPoll.executeOrThrow({ pollId, userId, redirectTo })
      }
      isPending={assignPoll.isPending}
      assignedMessage={t("pollAssigned", { defaultValue: "Poll assigned" })}
      notUnassignedMessage={t("assignPollNotUnassigned", {
        defaultValue: "This poll is no longer unassigned.",
      })}
      {...props}
    />
  );
}
