"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import copy from "copy-to-clipboard";
import {
  CalendarCheckIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  LockIcon,
  PlayIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import { AddToCalendarButton } from "@/features/calendars/components/add-to-calendar-button";
import { PollTimesScope, usePoll } from "@/features/poll/client";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import type { PollStatus } from "@/features/poll/schema";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { trpc } from "@/trpc/client";
import { alertBleedClassName, PollPanel } from "./poll-section";

/** The vote page link and the ways to share it, under an alert when the poll is closed or scheduled. */
export function PollStatusCard({
  pollId,
  status,
  inviteLink,
  event,
  floating,
  showInviteLink = true,
  preview,
  details,
}: {
  pollId: string;
  status: PollStatus;
  inviteLink: string;
  event: { id: string; start: Date; duration: number } | null;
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
          <AlertAction>
            <AddToCalendarButton eventId={event.id} />
          </AlertAction>
        </Alert>
      ) : null}
      {showInviteLink ? (
        <StatusCard
          inviteLink={inviteLink}
          actions={<CopyLinkButton inviteLink={inviteLink} />}
          preview={preview}
          details={details}
        />
      ) : null}
    </div>
  );
}

/**
 * The invite page preview beside the invite link, its copy button and the
 * event facts.
 */
function StatusCard({
  inviteLink,
  actions,
  preview,
  details,
}: {
  inviteLink: string;
  actions: React.ReactNode;
  preview?: React.ReactNode;
  details?: React.ReactNode;
}) {
  return (
    <PollPanel className="flex items-stretch gap-6 p-(--panel-inset) sm:p-4 *:[--card:inherit]">
      {preview}
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <div className="text-sm">
          <p className="text-muted-foreground">
            <Trans i18nKey="invitePage" defaults="Invite page" />
          </p>
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <a
              href={inviteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate hover:underline"
            >
              {inviteLink.replace(/^https?:\/\//, "")}
            </a>
            {/* Pulled into the line's height, so the link spaces like the facts. */}
            <div className="-my-1 flex shrink-0 items-center gap-2">
              {actions}
            </div>
          </div>
        </div>
        {details}
      </div>
    </PollPanel>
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
  const router = useRouter();
  // The page is server rendered, so the new status shows once it refreshes.
  const reopenPoll = trpc.polls.reopen.useMutation({
    onSuccess: (res) => {
      const refusal = getOpenPollLimitRefusal(res);
      if (refusal) {
        showOpenPollLimit("reopen", refusal.usage);
        return;
      }
      router.refresh();
    },
  });
  return (
    <Button
      loading={reopenPoll.isPending}
      onClick={() => reopenPoll.mutate({ pollId })}
    >
      <PlayIcon data-icon="inline-start" aria-hidden="true" />
      <Trans i18nKey="reopenPoll" defaults="Reopen poll" />
    </Button>
  );
}

/** An icon button; its tooltip reads Copied for two seconds after a copy. */
export function CopyLinkButton({ inviteLink }: { inviteLink: string }) {
  const { t } = useTranslation();
  const poll = usePoll();
  const [copied, setCopied] = React.useState(false);
  const timeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("copyInviteLink", {
              defaultValue: "Copy invite link",
            })}
            onClick={() => {
              posthog?.capture("poll_page:invite_link_copy", {
                source: "status_card",
                ...pollEventProperties({
                  pollId: poll.id,
                  spaceId: poll.spaceId,
                }),
              });
              if (copy(inviteLink)) {
                setCopied(true);
                clearTimeout(timeout.current);
                timeout.current = setTimeout(() => setCopied(false), 2000);
              }
            }}
          />
        }
      >
        {copied ? (
          <CheckIcon aria-hidden="true" />
        ) : (
          <CopyIcon aria-hidden="true" />
        )}
        {/* The aria-label names the button, so the copy is announced here. */}
        <span className="sr-only" aria-live="polite">
          {copied ? t("linkCopied", { defaultValue: "Link copied" }) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {copied ? (
          <Trans i18nKey="copied" defaults="Copied" />
        ) : (
          <Trans i18nKey="copyInviteLink" defaults="Copy invite link" />
        )}
      </TooltipContent>
    </Tooltip>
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
