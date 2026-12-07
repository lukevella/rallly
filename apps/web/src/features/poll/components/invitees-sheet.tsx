"use client";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@rallly/ui/sheet";
import { MailIcon } from "lucide-react";
import type React from "react";
import {
  EmptyState,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import {
  InviteeListPreview,
  InviteeRow,
} from "@/features/poll/components/invitee-list";
import type { PollInviteListItem } from "@/features/poll/invite/types";
import { Trans } from "@/i18n/client";

/** Everyone invited by email, with the status of their invite. */
export function InviteesSheet({
  invites,
  ...sheetProps
}: React.ComponentProps<typeof Sheet> & {
  invites: PollInviteListItem[];
}) {
  return (
    <Sheet {...sheetProps}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            <Trans i18nKey="pollInviteesHeading" defaults="Invitees" />
          </SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
          {invites.length === 0 ? (
            <div className="relative">
              <InviteeListPreview />
              <EmptyState className="absolute inset-0 py-0 backdrop-blur-[2px]">
                <EmptyStateIcon>
                  <MailIcon />
                </EmptyStateIcon>
                <EmptyStateTitle>
                  <Trans
                    i18nKey="shareDialogNoInvitesTitle"
                    defaults="No one invited yet"
                  />
                </EmptyStateTitle>
              </EmptyState>
            </div>
          ) : (
            <ul>
              {invites.map((invite) => (
                <InviteeRow
                  key={invite.id}
                  email={invite.email}
                  name={invite.name}
                  status={invite.status}
                  inviteId={invite.id}
                  inviteUrl={invite.inviteUrl}
                />
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
