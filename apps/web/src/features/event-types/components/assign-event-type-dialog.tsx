"use client";

import { assignEventTypeAction } from "@/features/event-types/actions";
import { AssignMemberDialog } from "@/features/space/member/components/assign-member-dialog";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Makes a member the host of an event type. */
export function AssignEventTypeDialog({
  eventTypeId,
  ...props
}: { eventTypeId: string } & Pick<
  React.ComponentProps<typeof AssignMemberDialog>,
  "members" | "currentUserId" | "open" | "onOpenChange"
>) {
  const { t } = useTranslation();
  const assignEventType = useSafeAction(assignEventTypeAction);

  return (
    <AssignMemberDialog
      title={
        props.currentUserId ? (
          <Trans i18nKey="reassignEventType" defaults="Reassign event type" />
        ) : (
          <Trans i18nKey="assignEventType" defaults="Assign event type" />
        )
      }
      assign={(userId) =>
        assignEventType.executeOrThrow({
          id: eventTypeId,
          userId,
          currentUserId: props.currentUserId,
        })
      }
      isPending={assignEventType.isPending}
      assignedMessage={t("eventTypeAssigned", {
        defaultValue: "Event type assigned",
      })}
      {...props}
    />
  );
}
