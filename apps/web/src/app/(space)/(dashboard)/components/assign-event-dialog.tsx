"use client";

import { AssignMemberDialog } from "@/features/space/member/components/assign-member-dialog";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { assignScheduledEventAction } from "../actions";

/** Makes a member of the space the host of an event nobody is assigned to. */
export function AssignEventDialog({
  eventId,
  ...props
}: { eventId: string } & Pick<
  React.ComponentProps<typeof AssignMemberDialog>,
  "members" | "open" | "onOpenChange"
>) {
  const { t } = useTranslation();
  const assignEvent = useSafeAction(assignScheduledEventAction, {
    invalidates: ["search"],
  });

  return (
    <AssignMemberDialog
      title={<Trans i18nKey="assignEvent" defaults="Assign event" />}
      assign={(userId) => assignEvent.executeOrThrow({ eventId, userId })}
      isPending={assignEvent.isPending}
      assignedMessage={t("eventAssigned", { defaultValue: "Event assigned" })}
      notUnassignedMessage={t("assignEventNotUnassigned", {
        defaultValue: "This event is no longer unassigned.",
      })}
      {...props}
    />
  );
}
