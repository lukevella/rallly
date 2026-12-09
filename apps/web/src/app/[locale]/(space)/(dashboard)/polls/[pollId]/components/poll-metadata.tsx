import { cn } from "@rallly/ui";
import { ClockIcon, MapPinIcon } from "lucide-react";
import type React from "react";
import { Trans } from "react-i18next/TransWithoutContext";
import { PollConferencingSummary } from "@/features/conferencing/components/poll-conferencing-summary";
import { PollStatusLabel } from "@/features/poll/components/poll-status-label";
import TruncatedLinkify from "@/features/poll/components/truncated-linkify";
import type { PollDetails as Poll } from "@/features/poll/types";
import { getTranslation } from "@/i18n/server";
import { formatDuration } from "@/lib/datetime/format";

const iconClassName = "size-4 shrink-0";

/**
 * Under the poll's title: its status, duration, location and video call.
 * `notifications` is the muted entry, which renders its own `dt`/`dd`.
 */
export async function PollMetadata({
  poll,
  notifications,
}: {
  poll: Poll;
  notifications?: React.ReactNode;
}) {
  const { t, i18n } = await getTranslation();
  const firstOption = poll.options[0];
  const sharedDuration =
    firstOption &&
    poll.options.every(
      (option) =>
        option.duration > 0 && option.duration === firstOption.duration,
    )
      ? firstOption.duration
      : null;
  const allDay =
    poll.options.length > 0 &&
    poll.options.every((option) => option.duration === 0);

  return (
    <dl className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 text-muted-foreground text-sm">
      {poll.status !== "canceled" ? (
        <div className="flex min-w-0 items-center">
          <dt className="sr-only">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="pollMetadataStatus"
              defaults="Status"
            />
          </dt>
          <dd>
            <PollStatusLabel status={poll.status} />
          </dd>
        </div>
      ) : null}
      {sharedDuration || allDay ? (
        <div className="flex min-w-0 items-center">
          <dt className="sr-only">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="eventHeaderDuration"
              defaults="Duration"
            />
          </dt>
          <dd className="flex items-center gap-1.5">
            <ClockIcon aria-hidden="true" className={iconClassName} />
            {sharedDuration ? (
              formatDuration(sharedDuration, i18n.language)
            ) : (
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="allDay"
                defaults="All day"
              />
            )}
          </dd>
        </div>
      ) : null}
      {poll.location ? (
        <div className="flex min-w-0 items-center">
          <dt className="sr-only">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="eventHeaderLocation"
              defaults="Location"
            />
          </dt>
          {/* Wraps rather than clipping, so a long address stays readable. */}
          <dd className="flex min-w-0 items-start gap-1.5">
            <MapPinIcon
              aria-hidden="true"
              className={cn(iconClassName, "mt-[calc((1lh-1rem)/2)]")}
            />
            <span className="min-w-0 break-words">
              <TruncatedLinkify>{poll.location}</TruncatedLinkify>
            </span>
          </dd>
        </div>
      ) : null}
      {poll.conferencing ? (
        <div className="flex min-w-0 items-center">
          <dt className="sr-only">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="eventHeaderVideoCall"
              defaults="Video call"
            />
          </dt>
          <dd className="flex min-w-0 items-center gap-1.5 [&>svg]:size-4 [&>svg]:shrink-0">
            <PollConferencingSummary
              conferencing={poll.conferencing}
              meetingUri={poll.event?.conferencingUri}
            />
          </dd>
        </div>
      ) : null}
      {notifications}
    </dl>
  );
}
