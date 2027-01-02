"use client";

import { Button } from "@rallly/ui/button";
import { CalendarCheckIcon } from "lucide-react";
import React from "react";
import {
  OptionDateTile,
  optionZone,
} from "@/features/poll/components/option-date";
import { Trans } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { AvailabilityPopover } from "./availability-popover";
import type { TableOption } from "./poll-results";
import { AvailabilityBar, BestMarker } from "./poll-results";
import { PollPanel } from "./poll-section";

type Participant = React.ComponentProps<
  typeof AvailabilityPopover
>["participants"][number];
type Option = { id: string; startTime: Date; duration: number };

/**
 * The most popular dates, so the host sees where the poll stands, and can
 * pick one, without switching to Results.
 */
export function SuggestedDates({
  dates,
  bestIds,
  participants,
  floating,
  canPick,
  onPick,
}: {
  /** Most popular first. */
  dates: TableOption[];
  bestIds: Set<string>;
  participants: Participant[];
  /** The poll's times float: shown as entered, not converted. */
  floating: boolean;
  canPick: boolean;
  onPick: (option: TableOption, source: string) => void;
}) {
  const participantsById = React.useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );
  const [leader, ...runnersUp] = dates;
  if (!leader) {
    return null;
  }
  const shared = { participants, participantsById, floating, canPick, onPick };
  const tied = dates.filter((option) => bestIds.has(option.id));
  const behind = dates.filter((option) => !bestIds.has(option.id));

  return (
    <PollPanel>
      <h3 className="border-button-outline border-b px-(--panel-inset) py-2.5 text-muted-foreground text-sm">
        <Trans i18nKey="pollEventsSuggestedDates" defaults="Suggested dates" />
      </h3>
      {bestIds.size > 1 ? (
        // No date leads a tie, so the tied dates read as equals, with
        // any lower ranked date set apart below them.
        <>
          <DateRows options={tied} highlight {...shared} />
          {behind.length > 0 ? (
            <div className="border-button-outline border-t">
              <DateRows options={behind} {...shared} />
            </div>
          ) : null}
        </>
      ) : (
        <>
          {/* Chip, date and action on one grid, the bar under the date, so
              dates line up with the runners up below. */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-(--panel-inset) py-5">
            <OptionDateTile option={leader} floating={floating} />
            <OptionLabel
              id={labelId(leader)}
              option={leader}
              floating={floating}
              size="lg"
              badge={<BestMarker />}
            />
            <PickButton
              className="max-sm:col-span-2 max-sm:col-start-2 max-sm:justify-self-start"
              option={leader}
              canPick={canPick}
              onPick={onPick}
            />
            <div className="col-span-2 col-start-2">
              <AvailabilityRow
                option={leader}
                participants={participants}
                participantsById={participantsById}
                floating={floating}
                highlight
                onPick={
                  canPick
                    ? () => onPick(leader, "overview_top_dates_breakdown")
                    : undefined
                }
              />
            </div>
          </div>
          {runnersUp.length > 0 ? (
            <div className="border-button-outline border-t">
              <DateRows options={runnersUp} {...shared} />
            </div>
          ) : null}
        </>
      )}
    </PollPanel>
  );
}

function labelId(option: Option) {
  return `suggested-date-${option.id}`;
}

function PickButton({
  option,
  canPick,
  onPick,
  className,
}: {
  option: TableOption;
  canPick: boolean;
  onPick: (option: TableOption, source: string) => void;
  className?: string;
}) {
  return (
    <Button
      className={className}
      disabled={!canPick}
      // The buttons share a name, so each says which date it picks.
      aria-describedby={labelId(option)}
      onClick={() => onPick(option, "overview_top_dates")}
    >
      <CalendarCheckIcon data-icon="inline-start" aria-hidden="true" />
      <Trans i18nKey="pollResultsPickThisDate" defaults="Pick this date" />
    </Button>
  );
}

/**
 * One row per date: chip, date, bar, count and pick button. The bar and the
 * button drop on phones, where the count opens a breakdown that has both.
 */
function DateRows({
  options,
  participants,
  participantsById,
  floating,
  highlight = false,
  canPick,
  onPick,
}: {
  options: TableOption[];
  participants: Participant[];
  participantsById: Map<string, { name: string; image: string | null }>;
  floating: boolean;
  highlight?: boolean;
  canPick: boolean;
  onPick: (option: TableOption, source: string) => void;
}) {
  return (
    <ul className="divide-y divide-button-outline">
      {options.map((option) => (
        <li
          key={option.id}
          className="flex items-center gap-4 px-(--panel-inset) py-3"
        >
          <OptionDateTile option={option} floating={floating} />
          <div className="min-w-0 flex-1">
            <OptionLabel
              id={labelId(option)}
              option={option}
              floating={floating}
            />
          </div>
          <div className="w-32 max-md:hidden">
            <AvailabilityBar
              yes={option.votes.yes}
              ifNeedBe={option.votes.ifNeedBe}
              no={option.votes.no}
              total={participants.length}
              participantsById={participantsById}
            />
          </div>
          <div className="max-sm:-mr-2">
            <AvailabilityPopover
              option={option}
              participants={participants}
              floating={floating}
              highlight={highlight}
              onFinalize={
                canPick
                  ? () => onPick(option, "overview_top_dates_breakdown")
                  : undefined
              }
            />
          </div>
          <PickButton
            className="max-sm:hidden"
            option={option}
            canPick={canPick}
            onPick={onPick}
          />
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
  onPick?: () => void;
}) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <AvailabilityBar
          yes={option.votes.yes}
          ifNeedBe={option.votes.ifNeedBe}
          no={option.votes.no}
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
          onFinalize={onPick}
        />
      </div>
    </div>
  );
}

/** The date, with the time range under it when the option has one. */
function OptionLabel({
  id,
  option,
  floating,
  size = "default",
  badge,
}: {
  id: string;
  option: Option;
  floating: boolean;
  size?: "default" | "lg";
  badge?: React.ReactNode;
}) {
  const { formatDateTime, formatTimeRangeEnds } = useDateTime();
  const zone = optionZone(option, floating);
  const times =
    option.duration > 0
      ? formatTimeRangeEnds(
          option.startTime,
          new Date(option.startTime.getTime() + option.duration * 60_000),
          zone,
        )
      : null;
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-center gap-3">
        <span
          id={id}
          className={
            size === "lg"
              ? "truncate font-medium text-base leading-6"
              : "truncate text-sm leading-5"
          }
        >
          {formatDateTime(option.startTime, "weekdayMonthDay", zone)}
        </span>
        {badge}
      </div>
      {times ? (
        <span className="text-muted-foreground text-sm tabular-nums leading-5">
          {/* Each time stays whole, so a narrow column breaks at the dash. */}
          <span className="whitespace-nowrap">{times.start} –</span>{" "}
          <span className="whitespace-nowrap">{times.end}</span>
        </span>
      ) : null}
    </div>
  );
}
