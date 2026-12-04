"use client";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@rallly/ui/sheet";
import React from "react";
import {
  INVITE_EMAIL_INPUT_ID,
  InviteByEmail,
} from "@/features/poll/components/invite-by-email";
import { InviteEmailUsage } from "@/features/poll/components/invite-email-usage";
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
  // Seeded from the page, then kept current from each send's result.
  const [usage, setUsage] = React.useState(inviteUsage);
  return (
    <Sheet {...sheetProps}>
      <SheetContent
        className="flex flex-col gap-0 p-0 sm:max-w-lg"
        data-testid="invite-participant-dialog"
        // Start in the email field, not on the usage tooltip in the header.
        // A closed poll disables the field, so focus falls back to the default.
        initialFocus={() => {
          const input = document.getElementById(INVITE_EMAIL_INPUT_ID);
          return input instanceof HTMLInputElement && !input.disabled
            ? input
            : true;
        }}
      >
        {/* A header bar of its own, so the title reads apart from the form;
            pe-12 keeps the usage clear of the close button in the corner. */}
        <SheetHeader className="flex-row items-center justify-between gap-3 space-y-0 border-b py-3 ps-6 pe-12">
          <SheetTitle className="text-base">
            <Trans
              i18nKey="shareDialogInviteByEmail"
              defaults="Invite by email"
            />
          </SheetTitle>
          {usage ? <InviteEmailUsage usage={usage} /> : null}
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
          <InviteByEmail
            pollId={pollId}
            pollStatus={pollStatus}
            onSendResult={(result) => {
              if (result.ok && result.usage) {
                setUsage(result.usage);
              } else if (!result.ok && result.reason === "monthlyLimit") {
                setUsage((prev) =>
                  prev ? { ...prev, used: prev.limit } : prev,
                );
              }
            }}
            scrollList={false}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
