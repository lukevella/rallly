"use client";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@rallly/ui/sheet";
import type React from "react";
import { InviteByEmail } from "@/features/poll/components/invite-by-email";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import type { PollStatus } from "@/features/poll/schema";
import { Trans } from "@/i18n/client";

/**
 * Email invites in a side sheet, for the poll page, which keeps its invitee
 * list in view beside it. Open it with `useSharePollDialog`.
 */
export function InviteByEmailSheet({
  pollId,
  pollStatus,
  inviteUsage,
  ...sheetProps
}: React.ComponentProps<typeof Sheet> & {
  pollId: string;
  pollStatus: PollStatus;
  inviteUsage: EmailInviteUsage | null;
}) {
  return (
    <Sheet {...sheetProps}>
      <SheetContent
        className="flex flex-col gap-0 p-0 sm:max-w-lg"
        data-testid="invite-participant-dialog"
      >
        {/* A header bar of its own, so the title reads apart from the form. */}
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle className="text-base">
            <Trans
              i18nKey="shareDialogInviteByEmail"
              defaults="Invite by email"
            />
          </SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
          <InviteByEmail
            pollId={pollId}
            pollStatus={pollStatus}
            initialUsage={inviteUsage}
            scrollList={false}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
