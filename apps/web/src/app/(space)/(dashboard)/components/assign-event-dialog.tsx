"use client";

import { AssignMemberDialog } from "@/features/space/member/components/assign-member-dialog";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { assignScheduledEventAction } from "../actions";

/** Makes a member of the space the host of an event. */
export function AssignEventDialog({
  eventId,
  ...props
}: { eventId: string } & Pick<
  React.ComponentProps<typeof AssignMemberDialog>,
  "members" | "currentUserId" | "open" | "onOpenChange"
>) {
  const { t } = useTranslation();
  const assignEvent = useSafeAction(assignScheduledEventAction, {
    invalidates: ["search"],
  });

  return (
    <AssignMemberDialog
      title={
        props.currentUserId ? (
          <Trans i18nKey="reassignEvent" defaults="Reassign event" />
        ) : (
          <Trans i18nKey="assignEvent" defaults="Assign event" />
        )
      }
      description={
        props.currentUserId ? (
          <Trans
            i18nKey="reassignEventDescription"
            defaults="Guests won't be notified. Any calendar event and video call link stay on the current host's account."
          />
        ) : null
      }
      assign={(userId) =>
        assignEvent.executeOrThrow({
          eventId,
          userId,
          currentUserId: props.currentUserId,
        })
      }
      isPending={assignEvent.isPending}
      assignedMessage={t("eventAssigned", { defaultValue: "Event assigned" })}
      {...props}
    />
  );
}
