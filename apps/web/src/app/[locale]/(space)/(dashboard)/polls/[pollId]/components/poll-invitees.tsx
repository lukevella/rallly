"use client";

import { MailIcon } from "lucide-react";
import type React from "react";
import {
  InviteeRowMenu,
  InviteeStatusPill,
} from "@/features/poll/components/invitee-list";
import type { PollInviteListItem } from "@/features/poll/invite/types";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { trpc } from "@/trpc/client";

/**
 * Everyone invited by email, with where their invite stands. Reads the
 * invite list the share dialog keeps fresh, seeded from the server, so
 * sending or removing an invite shows here without a reload.
 */
export function PollInvitees({
  pollId,
  title,
  initialInvites,
}: {
  pollId: string;
  title: React.ReactNode;
  initialInvites: PollInviteListItem[];
}) {
  const { data: invites = initialInvites } = trpc.polls.invites.list.useQuery(
    { pollId },
    { initialData: initialInvites },
  );

  if (invites.length === 0) {
    return null;
  }

  return (
    // Titled above the card, like Participants.
    <section aria-labelledby="poll-invitees" className="flex flex-col gap-4">
      <h2 id="poll-invitees" className="px-1 font-medium text-sm">
        {title}
        <span className="ml-2 font-normal text-muted-foreground tabular-nums">
          {invites.length}
        </span>
      </h2>
      {/* One grid for every row, so emails, statuses and times line up. */}
      <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] gap-x-3 divide-y divide-button-outline overflow-hidden rounded-xl border border-button-outline bg-card text-card-foreground dark:bg-foreground/[0.03]">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="col-span-full grid grid-cols-subgrid items-center py-2.5 pr-3 pl-5"
          >
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-full bg-foreground/5 text-muted-foreground"
            >
              <MailIcon className="size-3.5" />
            </span>
            <span className="truncate text-sm">{invite.email}</span>
            {/* Kept to its own width; grid cells stretch otherwise. */}
            <span className="flex">
              <InviteeStatusPill status={invite.status} />
            </span>
            <span className="whitespace-nowrap text-end text-muted-foreground text-sm">
              <RelativeTime value={invite.sentAt} />
            </span>
            <InviteeRowMenu
              inviteId={invite.id}
              email={invite.email}
              status={invite.status}
              inviteUrl={invite.inviteUrl}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
