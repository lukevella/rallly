"use client";

import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import { Card } from "@rallly/ui/card";
import { useDialog } from "@rallly/ui/dialog";
import { ArrowRightIcon, CalendarCheckIcon, StarIcon } from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { usePoll } from "@/features/poll/client";
import { optionZone } from "@/features/poll/components/option-date";
import {
  bestOptionIds,
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import { EventCalendarCard } from "@/features/scheduled-event/components/event-date-time";
import { Trans } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { AvailabilityPopover } from "./availability-popover";
import { FinalizeDialog } from "./finalize-dialog";
import type { TableOption } from "./poll-results";
import { AvailabilityBar } from "./poll-results";
import { PollSectionHeader } from "./poll-section";

type Participant = React.ComponentProps<
  typeof AvailabilityPopover
>["participants"][number];
type Option = { id: string; startTime: Date; duration: number };

const TOP_COUNT = 3;

/**
 * The most popular dates on the overview, so the host sees where the poll
 * stands, and can pick the leader, without switching to Results. Nothing
 * while no date has anyone available.
 */
export function TopDates({
  options,
  participants,
  timeZone,
}: {
  options: Option[];
  participants: Participant[];
  /** Null for a poll whose times float: shown as entered, not converted. */
  timeZone: string | null;
}) {
  const poll = usePoll();
  const floating = timeZone === null;
  const finalizeDialog = useDialog();
  const [pickedOptionId, setPickedOptionId] = React.useState<string>();
  const ranked = React.useMemo(
    () => rankOptionsByPopularity({ options, participants }),
    [options, participants],
  );
  const bestIds = bestOptionIds(ranked);
  const participantsById = React.useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );
  // A date no one can make isn't a contender.
  const top = ranked
    .filter(
      (option) => option.votes.yes.length + option.votes.ifNeedBe.length > 0,
    )
    .slice(0, TOP_COUNT);
  const [leader, ...runnersUp] = top;
  const tied = bestIds.size > 1;

  const finalizeDialogElement = pickedOptionId ? (
    // Keyed so a late success from one pick can never mark another as done.
    <FinalizeDialog
      key={pickedOptionId}
      {...finalizeDialog.dialogProps}
      optionId={pickedOptionId}
    />
  ) : null;

  const onPick = (option: TableOption, source: string) => {
    posthog?.capture("poll_finalize:dialog_open", {
      source,
      view: "overview",
      ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
    });
    setPickedOptionId(option.id);
    finalizeDialog.trigger();
  };

  // Once scheduled, the status card's alert names the date. The dialog is a
  // sibling under a stable root, so its success state survives the refresh
  // that schedules the poll.
  const showCard = poll.status !== "scheduled" && bestIds.size > 0;

  return (
    <>
      {leader && showCard ? (
        <section
          aria-labelledby="poll-top-dates"
          className="flex flex-col gap-4"
        >
          <PollSectionHeader
            id="poll-top-dates"
            title={<Trans i18nKey="pollTopDatesHeading" defaults="Top dates" />}
            action={
              <Button
                variant="ghost"
                render={<Link href={`/polls/${poll.id}/results`} />}
                nativeButton={false}
                onClick={() => {
                  posthog?.capture("poll_page:all_results_click", {
                    source: "overview_top_dates",
                    ...pollEventProperties({
                      pollId: poll.id,
                      spaceId: poll.spaceId,
                    }),
                  });
                }}
              >
                <Trans
                  i18nKey="pollTopDatesSeeAll"
                  defaults="See all results"
                />
                <ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
              </Button>
            }
          />
          <Card className="gap-0 py-0">
            {tied ? (
              // No date leads a tie, so the tied dates read as equals, with
              // any lower ranked date set apart below them.
              <>
                <DateRows
                  options={top.filter((option) => bestIds.has(option.id))}
                  participants={participants}
                  participantsById={participantsById}
                  timeZone={timeZone}
                  highlight
                  onPick={onPick}
                />
                {top.some((option) => !bestIds.has(option.id)) ? (
                  <div className="border-button-outline border-t">
                    <DateRows
                      options={top.filter((option) => !bestIds.has(option.id))}
                      participants={participants}
                      participantsById={participantsById}
                      timeZone={timeZone}
                      onPick={onPick}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {/* Chip, date and action on one grid, the bar under the date, so
                dates line up with the runners up below. */}
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-5">
                  <OptionCalendarCard option={leader} timeZone={timeZone} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="flex items-center gap-1 font-medium text-amber-600 text-xs leading-4 dark:text-amber-400">
                      <StarIcon
                        aria-hidden="true"
                        className="size-3.5 fill-amber-400 text-amber-400"
                      />
                      <Trans i18nKey="pollStatsBestDate" defaults="Best date" />
                    </p>
                    <OptionLabel
                      option={leader}
                      floating={floating}
                      size="lg"
                    />
                  </div>
                  <Button
                    className="max-sm:col-span-2 max-sm:col-start-2 max-sm:justify-self-start"
                    onClick={() => onPick(leader, "overview_top_dates")}
                  >
                    <CalendarCheckIcon
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    <Trans
                      i18nKey="pollResultsPickThisDate"
                      defaults="Pick this date"
                    />
                  </Button>
                  <div className="col-span-2 col-start-2">
                    <AvailabilityRow
                      option={leader}
                      participants={participants}
                      participantsById={participantsById}
                      floating={floating}
                      highlight
                      onPick={() =>
                        onPick(leader, "overview_top_dates_breakdown")
                      }
                    />
                  </div>
                </div>
                {runnersUp.length > 0 ? (
                  <div className="border-button-outline border-t">
                    <DateRows
                      options={runnersUp}
                      participants={participants}
                      participantsById={participantsById}
                      timeZone={timeZone}
                      onPick={onPick}
                    />
                  </div>
                ) : null}
              </>
            )}
          </Card>
        </section>
      ) : null}
      {finalizeDialogElement}
    </>
  );
}

/**
 * One row per date: chip, date, bar and count. The bar drops on phones,
 * where the count carries it.
 */
function DateRows({
  options,
  participants,
  participantsById,
  timeZone,
  highlight = false,
  onPick,
}: {
  options: TableOption[];
  participants: Participant[];
  participantsById: Map<string, { name: string; image: string | null }>;
  timeZone: string | null;
  highlight?: boolean;
  onPick: (option: TableOption, source: string) => void;
}) {
  return (
    <ul className="divide-y divide-button-outline">
      {options.map((option) => (
        <li key={option.id} className="flex items-center gap-4 px-5 py-3">
          <OptionCalendarCard option={option} timeZone={timeZone} />
          <div className="min-w-0 flex-1">
            <OptionLabel option={option} floating={timeZone === null} />
          </div>
          <div className="w-40 max-sm:hidden">
            <AvailabilityBar
              yes={option.votes.yes}
              ifNeedBe={option.votes.ifNeedBe}
              total={participants.length}
              participantsById={participantsById}
            />
          </div>
          {/* Pulled into the gutter, so its count lines up with the
              leader's above, not the button's padding. */}
          <div className="-mr-2">
            <AvailabilityPopover
              option={option}
              participants={participants}
              floating={timeZone === null}
              highlight={highlight}
              view="overview_top_dates"
              onFinalize={() => onPick(option, "overview_top_dates_breakdown")}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The leader's bar across the card, with its count and breakdown. */
function AvailabilityRow({
  option,
  participants,
  participantsById,
  floating,
  highlight,
  onPick,
}: {
  option: TableOption;
  participants: Participant[];
  participantsById: Map<string, { name: string; image: string | null }>;
  floating: boolean;
  highlight: boolean;
  onPick: () => void;
}) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <AvailabilityBar
          yes={option.votes.yes}
          ifNeedBe={option.votes.ifNeedBe}
          total={participants.length}
          participantsById={participantsById}
        />
      </div>
      <div className="-mr-2">
        <AvailabilityPopover
          option={option}
          participants={participants}
          floating={floating}
          highlight={highlight}
          view="overview_top_dates"
          onFinalize={onPick}
        />
      </div>
    </div>
  );
}

/** The month and day chip used for scheduled events. */
function OptionCalendarCard({
  option,
  timeZone,
}: {
  option: Option;
  timeZone: string | null;
}) {
  return (
    <EventCalendarCard
      start={option.startTime}
      allDay={option.duration === 0}
      timeZone={timeZone}
      className="size-10 rounded-lg"
    />
  );
}

/** The date, with the start time under it when the option has one. */
function OptionLabel({
  option,
  floating,
  size = "default",
}: {
  option: Option;
  floating: boolean;
  size?: "default" | "lg";
}) {
  const { formatDateTime } = useDateTime();
  const zone = optionZone(option, floating);
  return (
    <div className="flex min-w-0 flex-col">
      <span
        className={
          size === "lg"
            ? "truncate font-medium text-base leading-6"
            : "truncate text-sm leading-5"
        }
      >
        {formatDateTime(option.startTime, "weekdayMonthDay", zone)}
      </span>
      {option.duration > 0 ? (
        <span className="text-muted-foreground text-sm tabular-nums leading-5">
          {formatDateTime(option.startTime, "time", zone)}
        </span>
      ) : null}
    </div>
  );
}
