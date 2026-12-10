"use client";

import { posthog } from "@rallly/posthog/client";
import { Card, CardContent, CardTitle } from "@rallly/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@rallly/ui/field";
import { FormField } from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { Switch } from "@rallly/ui/switch";
import { VoteIcon } from "@rallly/ui/vote-icon";
import {
  BarChart2Icon,
  CalendarClockIcon,
  ListChecksIcon,
  MailIcon,
  MessageCircleIcon,
  UsersIcon,
  VenetianMaskIcon,
} from "lucide-react";
import { useFormContext } from "react-hook-form";
import { SettingIcon } from "@/components/setting-icon";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import type { PollSettingsFormData } from "@/features/poll/components/forms/types";
import type { VoteType } from "@/features/poll/constants";
import { Trans } from "@/i18n/client";

/**
 * Each answer as its icon plus its name, so the choice shows exactly what a
 * participant will see. The icons separate the answers, so no punctuation is
 * needed between them. The base VoteIcon is used rather than the app wrapper
 * because that one always sets a <title>, which screen readers would announce
 * on top of the name beside it ("Yes Yes, If need be If need be").
 */
function VoteOptionLabel({ types }: { types: VoteType[] }) {
  const labels: Record<VoteType, React.ReactNode> = {
    yes: <Trans i18nKey="yes" defaults="Yes" />,
    ifNeedBe: <Trans i18nKey="ifNeedBe" defaults="If need be" />,
    no: <Trans i18nKey="no" defaults="No" />,
  };

  return (
    <span className="flex items-center gap-x-2.5">
      {types.map((type) => (
        <span key={type} className="flex items-center gap-x-1">
          <VoteIcon type={type} />
          {labels[type]}
        </span>
      ))}
    </span>
  );
}

export const PollSettingsForm = ({
  children,
  hasTentativeVotes = false,
  timeZoneSetting,
}: React.PropsWithChildren<{
  /** A row for the poll's time zone, first in the list. */
  timeZoneSetting?: React.ReactNode;
  /**
   * True when responses already use the tentative vote. Those votes stay
   * valid, so the answer set is locked to keep them re-saveable; the same
   * rule is enforced in the modify mutation.
   */
  hasTentativeVotes?: boolean;
}>) => {
  const form = useFormContext<PollSettingsFormData>();
  const isFree = useIsFree();

  return (
    <Card>
      <div className="px-3 pt-3 sm:px-4 sm:pt-4">
        <CardTitle>
          <Trans i18nKey="settings" />
        </CardTitle>
      </div>
      <CardContent className="flex flex-col gap-6">
        <FieldGroup variant="divided">
          {timeZoneSetting}
          <FormField
            control={form.control}
            name="requireParticipantEmail"
            render={({ field }) => (
              <Field orientation="horizontal">
                <SettingIcon>
                  <MailIcon />
                </SettingIcon>
                <FieldContent>
                  <FieldLabel htmlFor="require-participant-email">
                    <Trans
                      i18nKey="requireParticipantEmailTitle"
                      defaults="Require email"
                    />
                  </FieldLabel>
                  <FieldDescription>
                    <Trans
                      i18nKey="requireParticipantEmailDescription"
                      defaults="Participants must provide an email address to respond."
                    />
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="require-participant-email"
                  checked={!!field.value}
                  onCheckedChange={field.onChange}
                />
              </Field>
            )}
          />
          <FormField
            control={form.control}
            name="deadline"
            render={({ field }) => (
              <Field
                orientation="responsive"
                className="@md/field-group:gap-2 gap-4"
              >
                <SettingIcon>
                  <CalendarClockIcon />
                </SettingIcon>
                <FieldContent>
                  <FieldLabel htmlFor="poll-deadline">
                    <Trans i18nKey="pollDeadlineTitle" defaults="Expiry" />
                  </FieldLabel>
                  <FieldDescription>
                    <Trans
                      i18nKey="pollDeadlineDescription"
                      defaults="The poll closes automatically at this date and time. Leave empty to keep it open."
                    />
                  </FieldDescription>
                </FieldContent>
                <Input
                  id="poll-deadline"
                  type="datetime-local"
                  className="w-auto"
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </Field>
            )}
          />
          <FormField
            control={form.control}
            name="maxParticipantsPerOption"
            render={({ field }) => (
              <Field
                orientation="responsive"
                className="@md/field-group:gap-2 gap-4"
              >
                <SettingIcon>
                  <UsersIcon />
                </SettingIcon>
                <FieldContent>
                  <FieldLabel htmlFor="max-participants-per-option">
                    <Trans
                      i18nKey="maxParticipantsPerOptionTitle"
                      defaults="Participant limit per option"
                    />
                  </FieldLabel>
                  <FieldDescription>
                    <Trans
                      i18nKey="maxParticipantsPerOptionDescription"
                      defaults="Once an option has this many yes answers, nobody else can answer yes to it. Leave empty for no limit."
                    />
                  </FieldDescription>
                </FieldContent>
                <Input
                  id="max-participants-per-option"
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  inputMode="numeric"
                  className="w-24"
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </Field>
            )}
          />
          <FormField
            control={form.control}
            name="enableComments"
            render={({ field }) => (
              <Field orientation="horizontal">
                <SettingIcon>
                  <MessageCircleIcon />
                </SettingIcon>
                <FieldContent>
                  <FieldLabel htmlFor="enable-comments">
                    <Trans i18nKey="commentsSettingTitle" defaults="Comments" />
                  </FieldLabel>
                  <FieldDescription>
                    <Trans
                      i18nKey="commentsSettingDescription"
                      defaults="Allow participants to post public comments on the poll."
                    />
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="enable-comments"
                  checked={!!field.value}
                  onCheckedChange={(checked) => {
                    field.onChange(checked);
                    posthog?.capture("poll_settings:comments_toggle_click", {
                      enabled: checked,
                    });
                  }}
                />
              </Field>
            )}
          />
          <FormField
            control={form.control}
            name="allowTentativeVotes"
            render={({ field }) => {
              // Only turning the option off is locked, matching the server
              // guard: that is the direction that would strand existing
              // tentative votes. Turning it back on is always allowed, so a
              // poll already set to yes/no stays switchable even while it
              // still holds tentative votes cast earlier.
              const isLocked = hasTentativeVotes && !!field.value;

              return (
                // Responsive rather than horizontal: the select is far wider
                // than a switch, so below the field group's @md breakpoint it
                // stacks under the label instead of crushing it to one word
                // per line.
                <Field
                  orientation="responsive"
                  className="@md/field-group:gap-2 gap-4"
                >
                  <SettingIcon>
                    <ListChecksIcon />
                  </SettingIcon>
                  <FieldContent>
                    <FieldLabel htmlFor="vote-options">
                      <Trans
                        i18nKey="responseOptions"
                        defaults="Response options"
                      />
                    </FieldLabel>
                    <FieldDescription>
                      {isLocked ? (
                        <Trans
                          i18nKey="voteOptionsLockedDescription"
                          defaults={
                            'Locked: participants have already answered "if need be".'
                          }
                        />
                      ) : (
                        <Trans
                          i18nKey="voteOptionsSettingDescription"
                          defaults="The answers participants can give for each option."
                        />
                      )}
                    </FieldDescription>
                  </FieldContent>
                  {/* A choice between two answer sets rather than a toggle: the
                    setting removes an answer rather than enabling a feature, so
                    a switch would have to ship pre-enabled to keep existing
                    polls unchanged, unlike every other switch in this card. */}
                  {/* The wrapper takes the responsive orientation's `*:w-full`
                    so the select inside sizes to its content rather than
                    stretching across the row when stacked. */}
                  <div>
                    <Select
                      items={{
                        yesIfNeedBeNo: (
                          <VoteOptionLabel types={["yes", "ifNeedBe", "no"]} />
                        ),
                        yesNo: <VoteOptionLabel types={["yes", "no"]} />,
                      }}
                      disabled={isLocked}
                      value={field.value ? "yesIfNeedBeNo" : "yesNo"}
                      onValueChange={(value) => {
                        if (!value) {
                          return;
                        }
                        const allowTentativeVotes = value === "yesIfNeedBeNo";
                        field.onChange(allowTentativeVotes);
                        posthog?.capture("poll_settings:vote_options_change", {
                          allow_tentative_votes: allowTentativeVotes,
                        });
                      }}
                    >
                      <SelectTrigger id="vote-options">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yesIfNeedBeNo">
                          <VoteOptionLabel types={["yes", "ifNeedBe", "no"]} />
                        </SelectItem>
                        <SelectItem value="yesNo">
                          <VoteOptionLabel types={["yes", "no"]} />
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </Field>
              );
            }}
          />
        </FieldGroup>
        {/* Plan gated settings share one Pro label on the section instead of
          a badge per row. Each switch still opens the pay wall on a free
          space, so the controls stay enabled. The divider sits on a wrapper
          because a legend cuts into its own fieldset's border. */}
        <div className="border-t pt-4">
          <FieldSet className="gap-0">
            <FieldLegend
              variant="label"
              className="mb-4 flex items-center gap-2"
            >
              <Trans i18nKey="pollSettingsAdvanced" defaults="Advanced" />
              {isFree ? <ProBadge /> : null}
            </FieldLegend>
            <FieldGroup variant="divided">
              <FormField
                control={form.control}
                name="hideParticipants"
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <SettingIcon>
                      <VenetianMaskIcon />
                    </SettingIcon>
                    <FieldContent>
                      <FieldLabel htmlFor="hide-participants">
                        <Trans
                          i18nKey="hideParticipantsTitle"
                          defaults="Hide participant names"
                        />
                      </FieldLabel>
                      <FieldDescription>
                        <Trans
                          i18nKey="hideParticipantsDescription"
                          defaults="Participants will not be able to see the names of other respondents."
                        />
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="hide-participants"
                      checked={!!field.value}
                      onCheckedChange={(checked) => {
                        if (checked && isFree) {
                          showPayWall({
                            from: "poll-settings",
                            setting: "hideParticipants",
                          });
                        } else {
                          field.onChange(checked);
                        }
                      }}
                    />
                  </Field>
                )}
              />
              <FormField
                control={form.control}
                name="hideScores"
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <SettingIcon>
                      <BarChart2Icon />
                    </SettingIcon>
                    <FieldContent>
                      <FieldLabel htmlFor="hide-scores">
                        <Trans
                          i18nKey="hideScoresTitle"
                          defaults="Hide votes"
                        />
                      </FieldLabel>
                      <FieldDescription>
                        <Trans
                          i18nKey="hideScoresDescription"
                          defaults="Hide everyone's votes from a participant until they cast their own."
                        />
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="hide-scores"
                      checked={!!field.value}
                      onCheckedChange={(checked) => {
                        if (checked && isFree) {
                          showPayWall({
                            from: "poll-settings",
                            setting: "hideScores",
                          });
                        } else {
                          field.onChange(checked);
                        }
                      }}
                    />
                  </Field>
                )}
              />
            </FieldGroup>
          </FieldSet>
        </div>
      </CardContent>
      {children}
    </Card>
  );
};
