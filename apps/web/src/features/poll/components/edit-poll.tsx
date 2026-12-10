"use client";

import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@rallly/ui/card";
import { Form } from "@rallly/ui/form";
import { useRouter } from "next/navigation";
import React from "react";
import { useForm } from "react-hook-form";
import { Link } from "@/components/link";
import { useModalContext } from "@/components/modal/modal-provider";
import type { ConferencingOptions } from "@/features/conferencing/components/conferencing-field";
import {
  toConferencingFormValues,
  toPollConferencing,
} from "@/features/conferencing/components/conferencing-field";
import { useParticipants, usePoll } from "@/features/poll/client";
import { DisplayTimeZoneSetting } from "@/features/poll/components/forms/display-time-zone-setting";
import { PollDetailsForm } from "@/features/poll/components/forms/poll-details-form";
import PollOptionsForm from "@/features/poll/components/forms/poll-options-form/poll-options-form";
import { toPollTimeZones } from "@/features/poll/components/forms/poll-options-form/utils";
import { PollSettingsForm } from "@/features/poll/components/forms/poll-settings";
import type {
  NewEventData,
  PollOptionsData,
} from "@/features/poll/components/forms/types";
import { useUpdatePollMutation } from "@/features/poll/components/mutations";
import { SelectedOptionsCount } from "@/features/poll/components/selected-options-count";
import type { PollDetails } from "@/features/poll/types";
import {
  filterParticipantsByVote,
  getOptionChanges,
  getStoredOptionDate,
} from "@/features/poll/utils";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import {
  addMinutesToWallTime,
  instantToWallTime,
} from "@/lib/datetime/wall-time";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

function getDefaultValues({
  poll,
  organizerTimeZone,
}: {
  poll: PollDetails;
  organizerTimeZone: string;
}): NewEventData {
  // A floating poll's wall times are stored labelled UTC and carry no zone.
  // Any other poll is edited in the zone its participants see, or else the
  // organizer's own.
  const entryZone = poll.floating
    ? "UTC"
    : (poll.displayTimeZone ?? organizerTimeZone);
  const firstOption = poll.options[0];
  const firstDate = firstOption
    ? firstOption.duration === 0
      ? getStoredOptionDate(firstOption.startTime, poll.timeZone)
      : instantToWallTime(firstOption.startTime, entryZone)
    : instantToWallTime(new Date(), entryZone);

  return {
    title: poll.title,
    location: poll.location ?? "",
    description: poll.description ?? "",
    ...toConferencingFormValues(poll.conferencing),
    navigationDate: firstDate.slice(0, 10),
    view: "month",
    options: poll.options.map((option) => {
      if (option.duration === 0) {
        return {
          type: "date" as const,
          date: getStoredOptionDate(option.startTime, poll.timeZone),
        };
      }
      const start = instantToWallTime(option.startTime, entryZone);
      return {
        type: "timeSlot" as const,
        start,
        end: addMinutesToWallTime(start, option.duration),
      };
    }),
    timeZone: poll.floating ? "" : entryZone,
    displayTimeZone: poll.displayTimeZone,
    duration: poll.options[0]?.duration || 60,
    hideParticipants: poll.hideParticipants,
    hideScores: poll.hideScores,
    enableComments: !poll.disableComments,
    allowTentativeVotes: poll.allowTentativeVotes,
    requireParticipantEmail: poll.requireParticipantEmail,
    deadline: poll.deadline ? toLocalInputValue(poll.deadline) : "",
    maxParticipantsPerOption: poll.maxParticipantsPerOption
      ? String(poll.maxParticipantsPerOption)
      : "",
  };
}

/**
 * What changed in the dates, or null when the options and the zone
 * participants see are as stored.
 */
function getDateChanges({
  poll,
  data,
  fallbackTimeZone,
  initialTimeZone,
}: {
  poll: PollDetails;
  data: PollOptionsData;
  fallbackTimeZone: string;
  /** The entry zone the form started with. */
  initialTimeZone: string;
}) {
  // A floating poll stays floating until the organizer gives it a zone.
  const entryZone = poll.floating
    ? data.timeZone || null
    : data.timeZone || fallbackTimeZone;
  const { timeZone, displayTimeZone } = entryZone
    ? toPollTimeZones({
        options: data.options,
        timeZone: entryZone,
        displayTimeZone: data.displayTimeZone,
      })
    : { timeZone: null, displayTimeZone: null };

  const { optionsToDelete, optionsToAdd } = getOptionChanges({
    storedOptions: poll.options,
    formOptions: data.options,
    entryZone: timeZone,
    floating: poll.floating,
    pollTimeZone: poll.timeZone,
  });

  const anchorsFloating = poll.floating && timeZone !== null;
  const displayChanged = displayTimeZone !== poll.displayTimeZone;
  // The options keep their instants, but the zone they were entered in is
  // stored too: an unpinned poll is finalized in it.
  const entryChanged =
    !poll.floating && timeZone !== null && data.timeZone !== initialTimeZone;

  if (
    !anchorsFloating &&
    !displayChanged &&
    !entryChanged &&
    optionsToDelete.length === 0 &&
    optionsToAdd.length === 0
  ) {
    return null;
  }

  return { timeZone, displayTimeZone, optionsToDelete, optionsToAdd };
}

const detailFields = [
  "title",
  "location",
  "description",
  "conferencingProvider",
  "conferencingUrl",
  "conferencingLabel",
] as const;

const settingFields = [
  "hideParticipants",
  "hideScores",
  "enableComments",
  "allowTentativeVotes",
  "requireParticipantEmail",
  "deadline",
  "maxParticipantsPerOption",
] as const;

/** A date as the `YYYY-MM-DDTHH:mm` value of a datetime-local input, in the browser's zone. */
function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The whole poll as one form, laid out like the create page and filled with
 * the poll's current values. Save sends only what changed.
 */
export function EditPoll({
  conferencing,
  returnHref,
}: {
  conferencing: ConferencingOptions | null;
  returnHref: string;
}) {
  const poll = usePoll();
  const { participants } = useParticipants();
  const { user } = useUser();
  const { t } = useTranslation();
  const router = useRouter();
  const modalContext = useModalContext();
  const update = useUpdatePollMutation();

  // The answer set is locked once a response uses the tentative vote, so
  // those votes stay re-saveable by their owner.
  const hasTentativeVotes = participants.some((participant) =>
    participant.votes.some((vote) => vote.type === "ifNeedBe"),
  );
  const hasVotes = participants.some(
    (participant) => participant.votes.length > 0,
  );

  // The stored entry zone comes before the device's, so the server and the
  // browser start from the same zone.
  const organizerTimeZone =
    user?.timeZone || poll.timeZone || getBrowserTimeZone();
  const [defaultValues] = React.useState(() =>
    getDefaultValues({ poll, organizerTimeZone }),
  );
  const form = useForm<NewEventData>({ defaultValues });

  const onSubmit = form.handleSubmit((data) => {
    const input: Parameters<typeof update.mutate>[0] = { pollId: poll.id };

    // Compared against the starting values rather than dirtyFields: the
    // Remove buttons clear a field with setValue, which doesn't mark it dirty.
    const isChanged = (
      field: (typeof detailFields)[number] | (typeof settingFields)[number],
    ) => (data[field] ?? "") !== (defaultValues[field] ?? "");

    const detailsChanged = detailFields.some(isChanged);
    if (detailsChanged) {
      input.title = data.title;
      input.location = data.location;
      input.description = data.description;
      input.conferencing = toPollConferencing(data) ?? null;
    }

    const dateChanges = getDateChanges({
      poll,
      data,
      fallbackTimeZone: organizerTimeZone,
      initialTimeZone: defaultValues.timeZone,
    });
    if (dateChanges) {
      input.timeZone = dateChanges.timeZone;
      input.displayTimeZone = dateChanges.displayTimeZone;
      input.optionsToDelete = dateChanges.optionsToDelete;
      input.optionsToAdd = dateChanges.optionsToAdd;
    }

    const settingsChanged = settingFields.some(isChanged);
    if (settingsChanged) {
      input.hideParticipants = data.hideParticipants;
      input.hideScores = data.hideScores;
      input.disableComments = !data.enableComments;
      input.allowTentativeVotes = data.allowTentativeVotes;
      input.requireParticipantEmail = data.requireParticipantEmail;
      input.deadline = data.deadline ? new Date(data.deadline) : null;
      input.maxParticipantsPerOption = data.maxParticipantsPerOption
        ? Number(data.maxParticipantsPerOption)
        : null;
    }

    if (!detailsChanged && !dateChanges && !settingsChanged) {
      router.push(returnHref);
      return;
    }

    const submit = () => {
      update.mutate(input, {
        onSuccess: (res) => {
          if (res.ok) {
            router.push(returnHref);
          }
        },
      });
    };

    const deletesVotedOptions = dateChanges?.optionsToDelete.some(
      (optionId) =>
        filterParticipantsByVote(participants, optionId, "yes").length > 0,
    );

    if (deletesVotedOptions) {
      modalContext.render({
        title: t("areYouSure", { defaultValue: "Are you sure?" }),
        content: (
          <Trans
            i18nKey="deletingOptionsWarning"
            defaults="You are deleting options that participants have voted for. Their votes will also be deleted."
            components={{ b: <strong /> }}
          />
        ),
        onOk: submit,
        okButtonProps: { variant: "destructive" },
        okText: t("delete"),
        cancelText: t("cancel"),
      });
    } else {
      submit();
    }
  });

  return (
    <Form {...form}>
      <form id="edit-poll" onSubmit={onSubmit} className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <Trans i18nKey="event" defaults="Event" />
            </CardTitle>
            <CardDescription>
              <Trans
                i18nKey="describeYourEvent"
                defaults="Describe what your event is about"
              />
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <PollDetailsForm conferencing={conferencing} />
          </CardContent>
        </Card>
        <PollOptionsForm floating={poll.floating} hasVotes={hasVotes} />
        <PollSettingsForm
          hasTentativeVotes={hasTentativeVotes}
          timeZoneSetting={<DisplayTimeZoneSetting floating={poll.floating} />}
        />
        <div className="sticky bottom-0 z-20 flex justify-center pt-2 pb-6">
          <div className="flex w-full max-w-md items-center justify-between gap-x-4 rounded-dock border border-popover-border bg-popover py-2 pr-2 pl-5 shadow-2xl shadow-black/40">
            <p className="min-w-0 truncate text-muted-foreground text-sm">
              <SelectedOptionsCount />
            </p>
            <div className="flex shrink-0 items-center gap-x-2">
              <Link
                href={returnHref}
                className={buttonVariants({
                  variant: "ghost",
                })}
              >
                <Trans i18nKey="cancel" defaults="Cancel" />
              </Link>
              <Button
                type="submit"
                variant="primary"
                className="px-4"
                loading={update.isPending}
              >
                <Trans i18nKey="saveChanges" defaults="Save changes" />
              </Button>
            </div>
          </div>
        </div>
      </form>
    </Form>
  );
}
