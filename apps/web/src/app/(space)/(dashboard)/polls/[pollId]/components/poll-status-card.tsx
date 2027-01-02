"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants, cn } from "@rallly/ui";
import { Alert, AlertAction, AlertTitle } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { ExternalLinkIcon, LockIcon, PlayIcon } from "lucide-react";
import type React from "react";
import { reopenPollAction } from "@/features/poll/actions";
import { usePoll } from "@/features/poll/client";
import {
  CopyInviteLinkButton,
  InvitePageCard,
} from "@/features/poll/components/invite-page-card";
import { ReopenScheduledPollDialog } from "@/features/poll/components/reopen-scheduled-poll-dialog";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import type { PollStatus } from "@/features/poll/schema";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { alertBleedClassName, panelClassName } from "./poll-section";

/** The vote page link and the ways to share it, under an alert when the poll no longer takes responses. */
export function PollStatusCard({
  pollId,
  status,
  inviteLink,
  eventId,
  showInviteLink = true,
  preview,
  details,
}: {
  pollId: string;
  status: PollStatus;
  inviteLink: string;
  /** The event that reopening cancels, null when there is none. */
  eventId: string | null;
  /** Off where only the alert belongs, as on Results. */
  showInviteLink?: boolean;
  /** A thumbnail of the invite page, beside the link from lg. */
  preview?: React.ReactNode;
  /** The event facts, beside the preview. */
  details?: React.ReactNode;
}) {
  // A scheduled poll is closed too. Its date is in the Events section.
  const isClosed = status !== "open";
  // Nothing to show takes no space, so it never adds a gap above the page.
  if (!isClosed && !showInviteLink) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      {isClosed ? (
        // One line at every width: the title is short enough to share it with
        // the button on a phone.
        <Alert
          className={cn(
            alertBleedClassName,
            "has-[>svg]:grid-cols-[auto_1fr_auto]",
          )}
        >
          <LockIcon aria-hidden="true" />
          <AlertTitle>
            <Trans
              i18nKey="pollStatusAlertClosed"
              defaults="This poll is closed"
            />
          </AlertTitle>
          <AlertAction className="mt-0 flex h-5 items-center group-has-[>svg]/alert:col-start-3">
            {status === "scheduled" ? (
              <ReopenScheduledButton pollId={pollId} eventId={eventId} />
            ) : (
              <ReopenButton pollId={pollId} />
            )}
          </AlertAction>
        </Alert>
      ) : null}
      {showInviteLink ? (
        <InvitePageCard
          inviteLink={inviteLink}
          actions={<CopyLinkButton inviteLink={inviteLink} />}
          preview={preview}
          details={details}
          className={cn(panelClassName, "p-(--panel-inset) sm:p-4")}
        />
      ) : null}
    </div>
  );
}

function ReopenButton({ pollId }: { pollId: string }) {
  // The action refreshes the server rendered page, so the new status shows.
  const reopenPoll = useSafeAction(reopenPollAction, {
    invalidates: ["search"],
  });

  const handleReopen = async () => {
    const res = await reopenPoll
      .executeOrThrow({ pollId })
      // useSafeAction reports the error
      .catch(() => null);
    const refusal = res && getOpenPollLimitRefusal(res);
    if (refusal) {
      showOpenPollLimit("reopen", refusal.usage);
    }
  };

  return (
    <Button loading={reopenPoll.isPending} onClick={handleReopen}>
      <PlayIcon data-icon="inline-start" aria-hidden="true" />
      <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
    </Button>
  );
}

function ReopenScheduledButton({
  pollId,
  eventId,
}: {
  pollId: string;
  eventId: string | null;
}) {
  const dialog = useDialog();
  return (
    <>
      <Button onClick={() => dialog.trigger()}>
        <PlayIcon data-icon="inline-start" aria-hidden="true" />
        <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
      </Button>
      <ReopenScheduledPollDialog
        pollId={pollId}
        eventId={eventId}
        {...dialog.dialogProps}
      />
    </>
  );
}

/** Copies the invite link, counted as a copy from the status card. */
function CopyLinkButton({ inviteLink }: { inviteLink: string }) {
  const poll = usePoll();
  return (
    <CopyInviteLinkButton
      inviteLink={inviteLink}
      onCopy={() =>
        posthog?.capture("poll_page:invite_link_copy", {
          source: "status_card",
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        })
      }
    />
  );
}

/** Opens the page participants see, in a new tab. */
export function ViewInvitePageButton({ inviteLink }: { inviteLink: string }) {
  const poll = usePoll();
  return (
    <a
      href={inviteLink}
      onClick={() =>
        posthog?.capture("poll_page:invite_page_open", {
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        })
      }
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants()}
    >
      <Trans i18nKey="invitePage" defaults="Invite page" />
      <ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
    </a>
  );
}
