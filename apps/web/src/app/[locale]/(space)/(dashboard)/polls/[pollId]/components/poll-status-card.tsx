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
import copy from "copy-to-clipboard";
import {
  CalendarCheckIcon,
  ExternalLinkIcon,
  LinkIcon,
  LockIcon,
  PlayIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import { AddToCalendarButton } from "@/features/calendars/components/add-to-calendar-button";
import { usePoll } from "@/features/poll/client";
import {
  getOpenPollLimitRefusal,
  showOpenPollLimit,
} from "@/features/poll/limit/client";
import type { PollStatus } from "@/features/poll/schema";
import { pollEventProperties } from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { trpc } from "@/trpc/client";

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
        <Alert>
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
        <Alert variant="primary">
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
 * The invite page preview beside the event facts, with the invite link and
 * its copy button in the footer.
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
    <section className="overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-button-outline ring-inset dark:bg-foreground/[0.03]">
      {preview || details ? (
        // Phones show no preview, so without facts there is nothing to show.
        <div className="flex items-stretch gap-6 p-4 sm:p-5 max-lg:[&:not(:has(dd))]:hidden">
          {preview}
          <div className="@container min-w-0 flex-1">{details}</div>
        </div>
      ) : null}
      {/* Tinted like the results table's header, to set the footer apart. */}
      <div className="flex flex-col gap-3 border-button-outline not-first:border-t bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:gap-2 sm:px-5 dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <LinkIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          {/* The icon stands in for the label, which stays for screen readers. */}
          <span className="sr-only">
            <Trans i18nKey="pollStatusCardInviteLink" defaults="Invite link:" />
          </span>
          <a
            href={inviteLink}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 truncate text-muted-foreground text-sm hover:text-foreground hover:underline"
          >
            {inviteLink.replace(/^https?:\/\//, "")}
          </a>
        </div>
        {/* Full width on phones, where the link takes its own line. */}
        <div className="flex shrink-0 items-center gap-2 *:flex-1 sm:*:flex-none">
          {actions}
        </div>
      </div>
    </section>
  );
}

function EventDate({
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

/** Reads Copied for two seconds after a copy, in place of a toast. */
export function CopyLinkButton({ inviteLink }: { inviteLink: string }) {
  const { t } = useTranslation();
  const poll = usePoll();
  const [copied, setCopied] = React.useState(false);
  const timeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <Button
      variant="ghost"
      aria-label={t("copyInviteLink", { defaultValue: "Copy invite link" })}
      onClick={() => {
        posthog?.capture("poll_page:invite_link_copy", {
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
        <Trans i18nKey="copied" defaults="Copied" />
      ) : (
        <Trans i18nKey="copy" defaults="Copy" />
      )}
      {/* The label above is hidden by aria-label, so the copy is announced here. */}
      <span className="sr-only" aria-live="polite">
        {copied ? t("linkCopied", { defaultValue: "Link copied" }) : null}
      </span>
    </Button>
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
