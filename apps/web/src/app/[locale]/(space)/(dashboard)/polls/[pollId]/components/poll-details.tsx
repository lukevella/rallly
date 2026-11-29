import { cn } from "@rallly/ui";
import { ClockIcon, MapPinIcon } from "lucide-react";
import { Trans } from "react-i18next/TransWithoutContext";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { PollConferencingSummary } from "@/features/conferencing/components/poll-conferencing-summary";
import TruncatedLinkify from "@/features/poll/components/truncated-linkify";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { PollDetails as Poll } from "@/features/poll/types";
import { getTranslation } from "@/i18n/server";
import { formatDuration } from "@/lib/datetime/format";

const factIconClassName =
  "mt-[calc((1lh-1rem)/2)] size-4 shrink-0 text-muted-foreground";

/**
 * The poll's facts, one per line (duration, location, video call), then the
 * answers participants can give and the organizer under labels, as the
 * invite page shows them.
 */
export async function PollDetails({
  poll,
  className,
}: {
  poll: Poll;
  className?: string;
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
    // The facts at the top; response options and organizer at the bottom,
    // by the card's footer, side by side where the card is wide enough.
    <div
      className={cn(
        "flex h-full flex-col justify-between gap-4 text-sm",
        className,
      )}
    >
      <dl className="flex flex-col gap-3 empty:hidden">
        {sharedDuration || allDay ? (
          <div>
            <dt className="sr-only">
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="eventHeaderDuration"
                defaults="Duration"
              />
            </dt>
            <dd className="flex items-start gap-2">
              <ClockIcon aria-hidden="true" className={factIconClassName} />
              <span className="min-w-0">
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
              </span>
            </dd>
          </div>
        ) : null}
        {poll.location ? (
          <div>
            <dt className="sr-only">
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="eventHeaderLocation"
                defaults="Location"
              />
            </dt>
            <dd className="flex items-start gap-2">
              <MapPinIcon aria-hidden="true" className={factIconClassName} />
              <span className="min-w-0">
                <TruncatedLinkify>{poll.location}</TruncatedLinkify>
              </span>
            </dd>
          </div>
        ) : null}
        {poll.conferencing ? (
          <div>
            <dt className="sr-only">
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="eventHeaderVideoCall"
                defaults="Video call"
              />
            </dt>
            <dd className="flex items-start gap-2 [&>svg]:mt-[calc((1lh-1rem)/2)] [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
              <PollConferencingSummary
                conferencing={poll.conferencing}
                meetingUri={poll.event?.conferencingUri}
              />
            </dd>
          </div>
        ) : null}
      </dl>
      <dl className="grid @md:grid-cols-2 gap-x-6 gap-y-3">
        <div>
          <dt className="text-muted-foreground">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="responseOptions"
              defaults="Response options"
            />
          </dt>
          <dd className="mt-1">
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <li className="flex items-center gap-2">
                <VoteIcon round type="yes" className="size-4" />
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="yes"
                  defaults="Yes"
                />
              </li>
              {poll.allowTentativeVotes ? (
                <li className="flex items-center gap-2">
                  <VoteIcon round type="ifNeedBe" className="size-4" />
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="app"
                    i18nKey="ifNeedBe"
                    defaults="If need be"
                  />
                </li>
              ) : null}
              <li className="flex items-center gap-2">
                <VoteIcon round type="no" className="size-4" />
                <Trans t={t} i18n={i18n} ns="app" i18nKey="no" defaults="No" />
              </li>
            </ul>
          </dd>
        </div>
        {poll.user ? (
          <div>
            <dt className="text-muted-foreground">
              <Trans
                t={t}
                i18n={i18n}
                ns="app"
                i18nKey="eventHeaderOrganizer"
                defaults="Organizer"
              />
            </dt>
            <dd className="mt-1 flex items-center gap-1">
              <span aria-hidden="true" className="flex shrink-0">
                <OptimizedAvatarImage
                  size="sm"
                  className="size-5"
                  name={poll.user.name}
                  src={poll.user.image ?? undefined}
                />
              </span>
              <span className="min-w-0 truncate">{poll.user.name}</span>
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}
