import { cn } from "@rallly/ui";
import { CheckIcon, XIcon } from "lucide-react";
import type React from "react";
import { Trans } from "react-i18next/TransWithoutContext";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { PollDetails as Poll } from "@/features/poll/types";
import { getTranslation } from "@/i18n/server";

/**
 * A setting by its name in the settings form, after a check when it is on or
 * a cross when it is off.
 */
function SettingItem({
  label,
  state,
  enabled,
}: {
  label: React.ReactNode;
  state: React.ReactNode;
  enabled: boolean;
}) {
  const Icon = enabled ? CheckIcon : XIcon;
  return (
    <li
      className={cn(
        "flex items-start gap-2",
        enabled ? undefined : "text-muted-foreground",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-[calc((1lh-1rem)/2)] size-4 shrink-0",
          enabled ? "text-green-600 dark:text-green-500" : undefined,
        )}
      />
      <span className="min-w-0">
        {label}
        <span className="sr-only"> ({state})</span>
      </span>
    </li>
  );
}

/**
 * The answers participants can give, as the invite page shows them, and a
 * summary of the poll's settings.
 */
export async function PollDetails({
  poll,
  className,
}: {
  poll: Poll;
  className?: string;
}) {
  const { t, i18n } = await getTranslation();
  const state = (enabled: boolean) =>
    enabled ? (
      <Trans
        t={t}
        i18n={i18n}
        ns="app"
        i18nKey="pollDetailsSettingOn"
        defaults="On"
      />
    ) : (
      <Trans
        t={t}
        i18n={i18n}
        ns="app"
        i18nKey="pollDetailsSettingOff"
        defaults="Off"
      />
    );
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
          <ul className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            <SettingItem
              enabled={poll.requireParticipantEmail}
              label={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="requireParticipantEmailTitle"
                  defaults="Require email"
                />
              }
              state={state(poll.requireParticipantEmail)}
            />
            <SettingItem
              enabled={!poll.disableComments}
              label={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="commentsSettingTitle"
                  defaults="Comments"
                />
              }
              state={state(!poll.disableComments)}
            />
            <SettingItem
              enabled={poll.hideParticipants}
              label={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="hideParticipantsTitle"
                  defaults="Hide participant names"
                />
              }
              state={state(poll.hideParticipants)}
            />
            <SettingItem
              enabled={poll.hideScores}
              label={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="app"
                  i18nKey="hideScoresTitle"
                  defaults="Hide votes"
                />
              }
              state={state(poll.hideScores)}
            />
          </ul>
        </dd>
      </div>
    </dl>
  );
}
