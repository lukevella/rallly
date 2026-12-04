import { cn } from "@rallly/ui";
import { Badge } from "@rallly/ui/badge";
import type React from "react";
import { Trans } from "react-i18next/TransWithoutContext";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { PollDetails as Poll } from "@/features/poll/types";
import { getTranslation } from "@/i18n/server";

/** A setting that is on, by its name in the settings form. */
function SettingItem({ children }: { children: React.ReactNode }) {
  return (
    <li>
      <Badge>{children}</Badge>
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
      <SettingItem key="timeZoneConversion">
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="automaticTimeZoneConversion"
          defaults="Automatic time zone conversion"
        />
      </SettingItem>
    ) : null,
    poll.requireParticipantEmail ? (
      <SettingItem key="requireParticipantEmail">
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="requireParticipantEmailTitle"
          defaults="Require email"
        />
      </SettingItem>
    ) : null,
    poll.disableComments ? null : (
      <SettingItem key="comments">
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="commentsSettingTitle"
          defaults="Comments"
        />
      </SettingItem>
    ),
    poll.hideParticipants ? (
      <SettingItem key="hideParticipants">
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="hideParticipantsTitle"
          defaults="Hide participant names"
        />
      </SettingItem>
    ) : null,
    poll.hideScores ? (
      <SettingItem key="hideScores">
        <Trans
          t={t}
          i18n={i18n}
          ns="app"
          i18nKey="hideScoresTitle"
          defaults="Hide votes"
        />
      </SettingItem>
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
