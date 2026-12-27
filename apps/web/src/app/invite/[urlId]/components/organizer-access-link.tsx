"use client";

import { posthog } from "@rallly/posthog/client";
import { appUrl } from "@rallly/utils/absolute-url";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";

/**
 * For the organizer of a guest poll who lost the browser they created it in:
 * logging in with its recovery email brings them back here, where the manage
 * access bar offers to add the poll to their account.
 */
export function OrganizerAccessLink({ pollId }: { pollId: string }) {
  return (
    <Link
      className="text-muted-foreground text-xs hover:text-foreground"
      href={appUrl(
        `/login?redirectTo=${encodeURIComponent(`/invite/${pollId}`)}`,
      )}
      onClick={() => {
        posthog?.capture("poll_vote:organizer_access_click", {
          poll_id: pollId,
        });
      }}
    >
      <Trans
        ns="invite"
        i18nKey="inviteOrganizerGetAccess"
        defaults="Organizer? Get access"
      />
    </Link>
  );
}
