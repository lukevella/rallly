"use client";

import { assignPollAction } from "@/features/poll/actions";
import { AssignMemberDialog } from "@/features/space/member/components/assign-member-dialog";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Makes a member of the space the organizer of a poll. */
export function AssignPollDialog({
  pollId,
  redirectTo,
  isScheduled,
  ...props
}: {
  pollId: string;
  /** Where to go when the poll now belongs to someone whose polls are private. */
  redirectTo?: "/polls";
  /** Its event goes along with the poll. */
  isScheduled: boolean;
} & Pick<
  React.ComponentProps<typeof AssignMemberDialog>,
  "members" | "currentUserId" | "onAssigned" | "open" | "onOpenChange"
>) {
  const { t } = useTranslation();
  const assignPoll = useSafeAction(assignPollAction, {
    invalidates: ["search"],
  });

  return (
    <AssignMemberDialog
      title={
        props.currentUserId ? (
          <Trans i18nKey="reassignPoll" defaults="Reassign poll" />
        ) : (
          <Trans i18nKey="assignPoll" defaults="Assign poll" />
        )
      }
      description={
        props.currentUserId && isScheduled ? (
          <Trans
            i18nKey="reassignEventDescription"
            defaults="Guests won't be notified. Any calendar event and video call link stay on the current host's account."
          />
        ) : null
      }
      assign={(userId) =>
        assignPoll.executeOrThrow({
          pollId,
          userId,
          currentUserId: props.currentUserId,
          redirectTo,
        })
      }
      isPending={assignPoll.isPending}
      assignedMessage={t("pollAssigned", { defaultValue: "Poll assigned" })}
      {...props}
    />
  );
}
