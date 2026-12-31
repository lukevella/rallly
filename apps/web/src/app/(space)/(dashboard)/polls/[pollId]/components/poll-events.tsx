"use client";

import { subject } from "@casl/ability";
import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import {
  ArrowRightIcon,
  CalendarPlusIcon,
  MoreHorizontalIcon,
} from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { AddToCalendarButton } from "@/features/calendars/components/add-to-calendar-button";
import { AddToCalendarMenuItems } from "@/features/calendars/components/add-to-calendar-menu-items";
import { PollTimesScope, usePoll } from "@/features/poll/client";
import { OptionDateTile } from "@/features/poll/components/option-date";
import type { PollCalendar } from "@/features/poll/types";
import {
  bestOptionIds,
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import type { PollEvent } from "@/features/scheduled-event/types";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { CancelEventDialog } from "../../../components/cancel-event-dialog";
import { FinalizeDialog } from "./finalize-dialog";
import type { TableOption } from "./poll-results";
import { PollPanel, PollSection } from "./poll-section";
import { SuggestedDates } from "./suggested-dates";

const SUGGESTED_COUNT = 3;

/** The poll's events, or the dates that suit most people until it has one. */
export function PollEvents({
  events,
  upcomingOptions,
  participants,
  calendar,
}: {
  events: PollEvent[];
  /** The poll's dates that haven't passed. */
  upcomingOptions: { id: string; startTime: Date; duration: number }[];
  participants: React.ComponentProps<typeof SuggestedDates>["participants"];
  calendar: PollCalendar;
}) {
  const poll = usePoll();
  const finalizeDialog = useDialog();
  const [pickedOptionId, setPickedOptionId] = React.useState<string>();
  const ranked = React.useMemo(
    () => rankOptionsByPopularity({ options: upcomingOptions, participants }),
    [upcomingOptions, participants],
  );
  // A date no one can make isn't a contender.
  const suggestions = ranked
    .filter(
      (option) => option.votes.yes.length + option.votes.ifNeedBe.length > 0,
    )
    .slice(0, SUGGESTED_COUNT);

  // Only a poll that isn't scheduled can be booked, even once its event is
  // canceled: reopening it brings the suggestions back.
  const canSchedule =
    poll.status !== "scheduled" &&
    events.every((event) => event.phase === "canceled");
  const showSuggestions = canSchedule && suggestions.length > 0;

  const pick = (option: TableOption, source: string) => {
    posthog?.capture("poll_finalize:dialog_open", {
      source,
      view: "overview",
      ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
    });
    setPickedOptionId(option.id);
    finalizeDialog.trigger();
  };

  return (
    // Every date here is a poll time.
    <PollTimesScope>
      <PollSection
        id="poll-events"
        title={<Trans i18nKey="events" defaults="Events" />}
        count={events.length > 1 ? events.length : undefined}
        action={showSuggestions ? <AllResultsLink /> : undefined}
      >
        {showSuggestions ? (
          <SuggestedDates
            dates={suggestions}
            bestIds={bestOptionIds(ranked)}
            participants={participants}
            floating={poll.floating}
            // The alert above the tabs' content says why nothing can be picked.
            canPick={poll.userId !== null}
            onPick={pick}
          />
        ) : canSchedule || events.length === 0 ? (
          <PollPanel className="px-(--panel-inset) py-4 text-muted-foreground text-sm">
            <NoSuggestions
              allPassed={
                poll.options.length > 0 && upcomingOptions.length === 0
              }
              hasResponses={participants.length > 0}
            />
          </PollPanel>
        ) : null}
        {events.length > 0 ? (
          <PollPanel>
            <ul className="divide-y divide-button-outline">
              {events.map((event) => (
                <EventRow key={event.id} event={event} />
              ))}
            </ul>
          </PollPanel>
        ) : null}
      </PollSection>
      {/* Beside the section, not in it, so its success state survives the
          refresh that schedules the poll. */}
      {pickedOptionId ? (
        // Keyed so a late success from one pick can never mark another as done.
        <FinalizeDialog
          key={pickedOptionId}
          {...finalizeDialog.dialogProps}
          optionId={pickedOptionId}
          calendar={calendar}
        />
      ) : null}
    </PollTimesScope>
  );
}

function AllResultsLink() {
  const poll = usePoll();
  return (
    <Button
      variant="ghost"
      render={<Link href={`/polls/${poll.id}/results`} />}
      nativeButton={false}
      onClick={() => {
        posthog?.capture("poll_page:all_results_click", {
          source: "overview_top_dates",
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        });
      }}
    >
      <Trans i18nKey="pollTopDatesSeeAll" defaults="See all results" />
      <ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
    </Button>
  );
}

/** Why there is neither an event nor a date to suggest. */
function NoSuggestions({
  allPassed,
  hasResponses,
}: {
  allPassed: boolean;
  hasResponses: boolean;
}) {
  const poll = usePoll();
  if (poll.status === "scheduled") {
    return (
      <Trans i18nKey="pollEventsNone" defaults="This poll has no events" />
    );
  }
  if (allPassed) {
    return (
      <Trans
        i18nKey="pollEventsAllDatesPassed"
        defaults="Every date in this poll has passed"
      />
    );
  }
  if (hasResponses) {
    return (
      <Trans
        i18nKey="pollEventsNobodyAvailable"
        defaults="Nobody is available on the upcoming dates"
      />
    );
  }
  if (poll.status === "closed") {
    return (
      <Trans
        i18nKey="pollEventsNoResponses"
        defaults="There are no suggested dates because nobody responded"
      />
    );
  }
  return (
    <Trans
      i18nKey="pollEventsAwaitingResponses"
      defaults="Suggested dates will appear here when people respond"
    />
  );
}

function EventRow({ event }: { event: PollEvent }) {
  const isUpcoming = event.phase === "upcoming";
  const isCanceled = event.phase === "canceled";
  return (
    <li className="flex items-center gap-4 px-(--panel-inset) py-3">
      <OptionDateTile
        option={{
          startTime: event.start,
          duration: event.allDay
            ? 0
            : (event.end.getTime() - event.start.getTime()) / 60_000,
        }}
        floating={event.timeZone === null}
        tone={isUpcoming ? "primary" : "muted"}
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "break-words font-medium text-sm leading-5",
            !isUpcoming && "text-muted-foreground",
            isCanceled && "line-through",
          )}
        >
          {event.title}
        </p>
        <p className="text-muted-foreground text-sm tabular-nums leading-5">
          <EventTime event={event} />
        </p>
      </div>
      {isUpcoming ? (
        <EventActions event={event} />
      ) : (
        <span className="text-muted-foreground text-sm">
          {isCanceled ? (
            <Trans i18nKey="canceled" defaults="Canceled" />
          ) : (
            <Trans i18nKey="pollEventsEnded" defaults="Ended" />
          )}
        </span>
      )}
    </li>
  );
}

function EventTime({ event }: { event: PollEvent }) {
  const { formatDateTime, formatTimeRangeEnds } = useDateTime();
  const zone =
    event.allDay || event.timeZone === null ? { timeZone: "UTC" } : {};
  const date = formatDateTime(
    event.start,
    event.isThisYear ? "weekdayMonthDay" : "dateFull",
    zone,
  );
  if (event.allDay) {
    return date;
  }
  const times = formatTimeRangeEnds(event.start, event.end, zone);
  return (
    <>
      {date},{" "}
      {/* Each time stays whole, so a narrow column breaks at the dash. */}
      <span className="whitespace-nowrap">{times.start} –</span>{" "}
      <span className="whitespace-nowrap">{times.end}</span>
    </>
  );
}

function EventActions({ event }: { event: PollEvent }) {
  const { t } = useTranslation();
  const { data: space, getMemberAbility } = useSpace();
  const cancelDialog = useDialog();
  const canCancel = getMemberAbility().can(
    "cancel",
    subject("ScheduledEvent", { spaceId: space.id, userId: event.userId }),
  );
  return (
    <div className="flex items-center gap-2">
      <AddToCalendarButton
        eventId={event.id}
        align="end"
        className="max-sm:hidden"
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("moreOptions", { defaultValue: "More options" })}
              // From sm the calendar has its own button, which leaves the
              // menu empty for someone who can't cancel.
              className={canCancel ? undefined : "sm:hidden"}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="sm:hidden">
              <CalendarPlusIcon />
              <Trans i18nKey="addToCalendar" defaults="Add to calendar" />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <AddToCalendarMenuItems eventId={event.id} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {canCancel ? (
            <>
              <DropdownMenuSeparator className="sm:hidden" />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => cancelDialog.trigger()}
              >
                <Trans i18nKey="cancelEvent" defaults="Cancel event" />
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <CancelEventDialog eventId={event.id} {...cancelDialog.dialogProps} />
    </div>
  );
}
