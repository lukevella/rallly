"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@rallly/ui/sheet";
import type React from "react";
import { InviteByEmail } from "@/features/poll/components/invite-by-email";
import type { PollStatus } from "@/features/poll/schema";
import { Trans } from "@/i18n/client";

/**
 * Email invites in a side sheet, for the poll page, which keeps its invitee
 * list in view beside it. Open it with `useSharePollDialog`.
 */
export function InviteByEmailSheet({
  pollId,
  pollStatus,
  ...sheetProps
}: React.ComponentProps<typeof Sheet> & {
  pollId: string;
  pollStatus: PollStatus;
}) {
  return (
    <Sheet {...sheetProps}>
      <SheetContent
        className="flex flex-col overflow-y-auto sm:max-w-lg"
        data-testid="invite-participant-dialog"
      >
        <SheetHeader>
          <SheetTitle>
            <Trans
              i18nKey="shareDialogInviteByEmail"
              defaults="Invite by email"
            />
          </SheetTitle>
          <SheetDescription>
            <Trans
              i18nKey="shareDialogEmailOnlyDescription"
              defaults="Invite people by email."
            />
          </SheetDescription>
        </SheetHeader>
        <InviteByEmail pollId={pollId} pollStatus={pollStatus} />
      </SheetContent>
    </Sheet>
  );
}
