"use client";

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
import VoteIcon from "@/features/poll/components/vote-icon";
import type { ResultsVisibility } from "@/features/poll/schema";
import { Trans } from "@/i18n/client";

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
export function PollDetails({
  allowTentativeVotes,
  requireParticipantEmail,
  disableComments,
  hideParticipants,
  resultsVisibility,
  convertsTimeZones,
  className,
}: {
  allowTentativeVotes: boolean;
  requireParticipantEmail: boolean;
  disableComments: boolean;
  hideParticipants: boolean;
  resultsVisibility: ResultsVisibility;
  /** Times show in each participant's own zone. */
  convertsTimeZones: boolean;
  className?: string;
}) {
  const settings = [
    convertsTimeZones ? (
      <SettingItem
        key="timeZoneConversion"
        icon={GlobeIcon}
        label={
          <Trans
            i18nKey="automaticTimeZoneConversion"
            defaults="Automatic time zone conversion"
          />
        }
        description={
          <Trans
            i18nKey="automaticTimeZoneConversionDescription"
            defaults="Show times to each participant in their own time zone."
          />
        }
      />
    ) : null,
    requireParticipantEmail ? (
      <SettingItem
        key="requireParticipantEmail"
        icon={MailIcon}
        label={
          <Trans
            i18nKey="requireParticipantEmailTitle"
            defaults="Require email"
          />
        }
        description={
          <Trans
            i18nKey="requireParticipantEmailDescription"
            defaults="Participants must provide an email address to respond."
          />
        }
      />
    ) : null,
    disableComments ? null : (
      <SettingItem
        key="comments"
        icon={MessageCircleIcon}
        label={<Trans i18nKey="commentsSettingTitle" defaults="Comments" />}
        description={
          <Trans
            i18nKey="commentsSettingDescription"
            defaults="Allow participants to post public comments on the poll."
          />
        }
      />
    ),
    hideParticipants ? (
      <SettingItem
        key="hideParticipants"
        icon={VenetianMaskIcon}
        label={
          <Trans
            i18nKey="hideParticipantsTitle"
            defaults="Hide participant names"
          />
        }
        description={
          <Trans
            i18nKey="hideParticipantsDescription"
            defaults="Participants will not be able to see the names of other respondents."
          />
        }
      />
    ) : null,
    resultsVisibility === "afterResponse" ? (
      <SettingItem
        key="resultsVisibility"
        icon={BarChart2Icon}
        label={
          <Trans
            i18nKey="resultsShownAfterResponding"
            defaults="Results shown after responding"
          />
        }
        description={
          <Trans
            i18nKey="resultsShownAfterRespondingDescription"
            defaults="Participants see how many votes each option has once they have responded."
          />
        }
      />
    ) : null,
    resultsVisibility === "never" ? (
      <SettingItem
        key="resultsVisibility"
        icon={BarChart2Icon}
        label={
          <Trans
            i18nKey="resultsNeverShown"
            defaults="Results never shown to participants"
          />
        }
        description={
          <Trans
            i18nKey="resultsNeverShownDescription"
            defaults="Participants only see their own response."
          />
        }
      />
    ) : null,
  ].filter(Boolean);
  return (
    <dl className={cn("flex flex-col gap-5 text-sm", className)}>
      <div>
        <dt className="text-muted-foreground">
          <Trans i18nKey="responseOptions" defaults="Response options" />
        </dt>
        <dd className="mt-2">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <li className="flex items-center gap-2">
              <VoteIcon type="yes" />
              <Trans i18nKey="yes" defaults="Yes" />
            </li>
            {allowTentativeVotes ? (
              <li className="flex items-center gap-2">
                <VoteIcon type="ifNeedBe" />
                <Trans i18nKey="ifNeedBe" defaults="If need be" />
              </li>
            ) : null}
            <li className="flex items-center gap-2">
              <VoteIcon type="no" />
              <Trans i18nKey="no" defaults="No" />
            </li>
          </ul>
        </dd>
      </div>
      {settings.length > 0 ? (
        <div>
          <dt className="text-muted-foreground">
            <Trans i18nKey="pollDetailsSettings" defaults="Settings" />
          </dt>
          <dd className="mt-2">
            <ul className="flex flex-wrap gap-1.5">{settings}</ul>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
