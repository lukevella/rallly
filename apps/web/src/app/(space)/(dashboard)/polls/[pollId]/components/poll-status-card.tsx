"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants, cn } from "@rallly/ui";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  CalendarCheckIcon,
  ExternalLinkIcon,
  LockIcon,
  PlayIcon,
} from "lucide-react";
import type React from "react";
import { AddToCalendarButton } from "@/features/calendars/components/add-to-calendar-button";
import { reopenPollAction } from "@/features/poll/actions";
import { PollTimesScope, usePoll } from "@/features/poll/client";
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
import { useDateTime } from "@/lib/datetime/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { alertBleedClassName, panelClassName } from "./poll-section";

/** The vote page link and the ways to share it, under an alert when the poll is closed or scheduled. */
export function PollStatusCard({
  pollId,
  status,
  inviteLink,
  event,
  alwaysNotifiesGuests,
  floating,
  showInviteLink = true,
  preview,
  details,
}: {
  pollId: string;
  status: PollStatus;
  inviteLink: string;
  event: { id: string; start: Date; duration: number } | null;
  /** Canceling the event emails its guests, whatever the host chooses. */
  alwaysNotifiesGuests: boolean;
  /** Times stored as UTC wall time: an all-day event or a floating poll. */
  floating: boolean;
  /** Off where only the closed or scheduled alert belongs, as on Results. */
  showInviteLink?: boolean;
  /** A thumbnail of the invite page, beside the link from lg. */
  preview?: React.ReactNode;
  /** The event facts, beside the preview. */
  details?: React.ReactNode;
}) {
  const alert = status === "closed" || (status === "scheduled" && event);
  // Nothing to show takes no space, so it never adds a gap above the page.
  if (!alert && !showInviteLink) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      {status === "closed" ? (
        <Alert className={alertBleedClassName}>
          <LockIcon aria-hidden="true" />
          <AlertTitle>
            <Trans
              i18nKey="pollStatusAlertClosed"
              defaults="This poll is closed"
            />
          </AlertTitle>
          <AlertDescription>
            <Trans
              i18nKey="pollStatusAlertClosedDescription"
              defaults="Participants can't add or change their responses."
            />
          </AlertDescription>
          <AlertAction>
            <ReopenButton pollId={pollId} />
          </AlertAction>
        </Alert>
      ) : status === "scheduled" && event ? (
        <Alert variant="primary" className={alertBleedClassName}>
          <CalendarCheckIcon aria-hidden="true" />
          <AlertTitle>
            <Trans
              i18nKey="pollStatusAlertScheduled"
              defaults="Scheduled for <date />"
              components={{
                date: <EventDate event={event} floating={floating} />,
              }}
            />
          </AlertTitle>
          <AlertDescription>
            <Trans
              i18nKey="pollStatusAlertScheduledDescription"
              defaults="Participants can no longer change their responses."
            />
          </AlertDescription>
          <AlertAction className="flex gap-2">
            <ReopenScheduledButton
              pollId={pollId}
              eventId={event.id}
              alwaysNotifiesGuests={alwaysNotifiesGuests}
            />
            <AddToCalendarButton eventId={event.id} />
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

/** The scheduled date, a poll time, in the poll's zone. */
function EventDate(props: React.ComponentProps<typeof EventDateText>) {
  return (
    <PollTimesScope>
      <EventDateText {...props} />
    </PollTimesScope>
  );
}

function EventDateText({
  event,
  floating,
}: {
  event: { start: Date; duration: number };
  floating: boolean;
}) {
  const { formatDateTime } = useDateTime();
  const zone = event.duration === 0 || floating ? { timeZone: "UTC" } : {};
  const date = formatDateTime(event.start, "weekdayMonthDay", zone);
  const time =
    event.duration === 0 ? null : formatDateTime(event.start, "time", zone);
  return <>{time ? `${date}, ${time}` : date}</>;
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
  alwaysNotifiesGuests,
}: {
  pollId: string;
  eventId: string;
  alwaysNotifiesGuests: boolean;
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
        alwaysNotifiesGuests={alwaysNotifiesGuests}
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
