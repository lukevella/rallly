"use client";

import { subject } from "@casl/ability";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { UserXIcon } from "lucide-react";
import { AssignPollDialog } from "@/features/poll/components/assign-poll-dialog";
import type { PollStatus } from "@/features/poll/schema";
import { useSpace } from "@/features/space/client";
import type { Assignee } from "@/features/space/member/components/assign-member-dialog";
import { Trans } from "@/i18n/client";
import { alertBleedClassName } from "./poll-section";

/** Says why no date can be picked, and lets an admin assign the poll. */
export function UnassignedPollAlert({
  pollId,
  spaceId,
  status,
  members,
}: {
  pollId: string;
  spaceId: string;
  status: PollStatus;
  members: Assignee[];
}) {
  const dialog = useDialog();
  const { getMemberAbility } = useSpace();
  const canAssign = getMemberAbility().can(
    "assign",
    subject("Poll", { spaceId, userId: null }),
  );

  return (
    <>
      <Alert className={alertBleedClassName}>
        <UserXIcon aria-hidden="true" />
        <AlertTitle>
          <Trans
            i18nKey="unassignedPollAlert"
            defaults="This poll is unassigned"
          />
        </AlertTitle>
        {status === "scheduled" && canAssign ? null : (
          <AlertDescription>
            {canAssign ? (
              <Trans
                i18nKey="unassignedPollAlertDescription"
                defaults="Assign it to a member before you pick a date."
              />
            ) : (
              <Trans
                i18nKey="unassignedPollAlertMemberDescription"
                defaults="Ask an admin of this space to assign it to a member."
              />
            )}
          </AlertDescription>
        )}
        {canAssign ? (
          <AlertAction>
            <Button onClick={() => dialog.trigger()}>
              <Trans i18nKey="assign" defaults="Assign" />
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
      {canAssign ? (
        <AssignPollDialog
          pollId={pollId}
          members={members}
          currentUserId={null}
          isScheduled={status === "scheduled"}
          redirectTo="/polls"
          {...dialog.dialogProps}
        />
      ) : null}
    </>
  );
}
