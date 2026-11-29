"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import copy from "copy-to-clipboard";
import { BarChart3Icon, CheckIcon, LinkIcon } from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { usePoll } from "@/features/poll/client";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";

// Content starts at the left edge; each fills its share up to a cap.
const actionClassName = "w-full justify-start sm:max-w-64 sm:flex-1";

/** The two things a host does most here: share the link, then see results. */
export function PollQuickActions({
  pollId,
  inviteLink,
}: {
  pollId: string;
  inviteLink: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <CopyInviteLinkButton inviteLink={inviteLink} />
      <Link
        href={`/polls/${pollId}/results`}
        className={buttonVariants({ size: "xl", className: actionClassName })}
      >
        <BarChart3Icon data-icon="inline-start" aria-hidden="true" />
        <Trans i18nKey="pollQuickActionsViewResults" defaults="View results" />
      </Link>
    </div>
  );
}

/** Reads Copied for two seconds after a copy, in place of a toast. */
function CopyInviteLinkButton({ inviteLink }: { inviteLink: string }) {
  const { t } = useTranslation();
  const poll = usePoll();
  const [copied, setCopied] = React.useState(false);
  const timeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <Button
      size="xl"
      className={actionClassName}
      onClick={() => {
        posthog?.capture("poll_page:invite_link_copy", {
          source: "quick_actions",
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        });
        if (copy(inviteLink)) {
          setCopied(true);
          clearTimeout(timeout.current);
          timeout.current = setTimeout(() => setCopied(false), 2000);
        }
      }}
    >
      {copied ? (
        <CheckIcon data-icon="inline-start" aria-hidden="true" />
      ) : (
        <LinkIcon data-icon="inline-start" aria-hidden="true" />
      )}
      {copied ? (
        <Trans i18nKey="copied" defaults="Copied" />
      ) : (
        <Trans i18nKey="copyInviteLink" defaults="Copy invite link" />
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? t("linkCopied", { defaultValue: "Link copied" }) : null}
      </span>
    </Button>
  );
}
