"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants, cn } from "@rallly/ui";
import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "@/components/link";

/**
 * Takes the host to where they manage the poll: the poll's page when signed
 * in, the legacy page for a guest host, since the poll's page needs an
 * account. Client only because the click is tracked.
 */
export function ManagePollLink({
  pollId,
  loggedIn,
  children,
}: {
  pollId: string;
  loggedIn: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      className={cn(buttonVariants(), "mr-1")}
      href={loggedIn ? `/polls/${pollId}` : `/poll/${pollId}`}
      onClick={() => {
        posthog?.capture("poll_vote:manage_poll_link_click", {
          poll_id: pollId,
          logged_in: loggedIn,
        });
      }}
    >
      {children}
      <ArrowUpRightIcon data-icon="inline-end" />
    </Link>
  );
}
