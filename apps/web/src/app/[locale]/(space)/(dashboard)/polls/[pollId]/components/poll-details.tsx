import { cn } from "@rallly/ui";
import { badgeVariants } from "@rallly/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import type { LucideIcon } from "lucide-react";
import {
  BarChart2Icon,
  GlobeIcon,
  MailIcon,
  MessageCircleIcon,
  VenetianMaskIcon,
} from "lucide-react";
import type React from "react";
import { Trans } from "react-i18next/TransWithoutContext";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { PollDetails as Poll } from "@/features/poll/types";
import { getTranslation } from "@/i18n/server";

/**
 * A setting that is on, with the icon and description the settings form uses.
 * The description is a tooltip, and is also read out with the name.
 */
function SettingItem({
  icon: Icon,
  label,
  description,
}: {
  icon: LucideIcon;
  label: React.ReactNode;
  description: React.ReactNode;
}) {
  return (
    <li>
      <Tooltip>
        <TooltipTrigger className={cn(badgeVariants(), "gap-1.5")}>
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          {label}
          <span className="sr-only">. {description}</span>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{description}</TooltipContent>
      </Tooltip>
    </li>
  );
}

/**
 * The answers participants can give, as the invite page shows them, and a
 * list of the settings that are on.
 */
export async function PollDetails({
  poll,
  className,
}: {
  poll: Poll;
  className?: string;
}) {
  const { t, i18n } = await getTranslation();
  const isTimePoll = poll.options.some((option) => option.duration > 0);
  const settings = [
    isTimePoll && !poll.floating && !poll.displayTimeZone ? (
      <SettingItem
        key="timeZoneConversion"
        icon={GlobeIcon}
        label={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="automaticTimeZoneConversion"
            defaults="Automatic time zone conversion"
          />
        }
        description={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="automaticTimeZoneConversionDescription"
            defaults="Show times to each participant in their own time zone."
          />
        }
      />
    ) : null,
    poll.requireParticipantEmail ? (
      <SettingItem
        key="requireParticipantEmail"
        icon={MailIcon}
        label={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="requireParticipantEmailTitle"
            defaults="Require email"
          />
        }
        description={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="requireParticipantEmailDescription"
            defaults="Participants must provide an email address to respond."
          />
        }
      />
    ) : null,
    poll.disableComments ? null : (
      <SettingItem
        key="comments"
        icon={MessageCircleIcon}
        label={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="commentsSettingTitle"
            defaults="Comments"
          />
        }
        description={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="commentsSettingDescription"
            defaults="Allow participants to post public comments on the poll."
          />
        }
      />
    ),
    poll.hideParticipants ? (
      <SettingItem
        key="hideParticipants"
        icon={VenetianMaskIcon}
        label={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="hideParticipantsTitle"
            defaults="Hide participant names"
          />
        }
        description={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="hideParticipantsDescription"
            defaults="Participants will not be able to see the names of other respondents."
          />
        }
      />
    ) : null,
    poll.hideScores ? (
      <SettingItem
        key="hideScores"
        icon={BarChart2Icon}
        label={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="hideScoresTitle"
            defaults="Hide votes"
          />
        }
        description={
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="hideScoresDescription"
            defaults="Hide everyone's votes from a participant until they cast their own."
          />
        }
      />
    ) : null,
  ].filter(Boolean);
  return (
    <dl className={cn("flex flex-col gap-5 text-sm", className)}>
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
        <dd className="mt-2">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <li className="flex items-center gap-2">
              <VoteIcon type="yes" />
              <Trans t={t} i18n={i18n} ns="app" i18nKey="yes" defaults="Yes" />
            </li>
            {poll.allowTentativeVotes ? (
              <li className="flex items-center gap-2">
                <VoteIcon type="ifNeedBe" />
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
              <VoteIcon type="no" />
              <Trans t={t} i18n={i18n} ns="app" i18nKey="no" defaults="No" />
            </li>
          </ul>
        </dd>
      </div>
      {settings.length > 0 ? (
        <div>
          <dt className="text-muted-foreground">
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="pollDetailsSettings"
              defaults="Settings"
            />
          </dt>
          <dd className="mt-2">
            <ul className="flex flex-wrap gap-1.5">{settings}</ul>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
