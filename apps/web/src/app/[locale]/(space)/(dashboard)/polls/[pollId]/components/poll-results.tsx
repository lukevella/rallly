"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@rallly/ui/segmented-control";
import {
  StackedProgress,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import Cookies from "js-cookie";
import {
  CalendarCheckIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  ClockIcon,
  ListIcon,
  MessageSquareTextIcon,
  StarIcon,
  Table2Icon,
  TrashIcon,
  UsersIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import React from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { PollTimesScope, usePoll } from "@/features/poll/client";
import { AddToContactsMenuItem } from "@/features/poll/components/add-to-contacts-menu-item";
import { optionZone } from "@/features/poll/components/option-date";
import {
  NewParticipantContactGroupDialog,
  ParticipantContactGroupsSubmenu,
} from "@/features/poll/components/participant-contact-groups";
import {
  CopyEditLinkMenuItem,
  DeleteParticipantModal,
  EditResponseMenuItem,
} from "@/features/poll/components/participant-dropdown";
import { VoteBreakdownList } from "@/features/poll/components/vote-breakdown";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { VoteType } from "@/features/poll/constants";
import type { ParticipantContactGroups } from "@/features/poll/participant/types";
import {
  bestOptionIds,
  pollEventProperties,
  rankOptionsByPopularity,
} from "@/features/poll/utils";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTime, useDateTimeConfig } from "@/lib/datetime/client";
import { formatDateParts, formatDuration } from "@/lib/datetime/format";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { AvailabilityPopover } from "./availability-popover";
import { ChatBubble } from "./chat-bubble";
import { FinalizeDialog } from "./finalize-dialog";
import { PollPanel, PollSectionEmpty } from "./poll-section";
import type { ResultsSort, ResultsView } from "./results-view-cookie";
import {
  parseResultsSort,
  parseResultsView,
  RESULTS_SORT_COOKIE,
  RESULTS_VIEW_COOKIE,
} from "./results-view-cookie";

type Option = { id: string; startTime: Date; duration: number };
type Participant = {
  id: string;
  name: string;
  email: string | null;
  image: string | null;
  votes: { optionId: string; type: VoteType }[];
  note: string | null;
  respondedAt: Date;
  viaInvite: boolean;
  editUrl: string;
};

type View = ResultsView;
type Sort = ResultsSort;

type PollResultsProps = React.ComponentProps<typeof PollResultsContent>;

/**
 * Every option with its availability, sortable by popularity or date, in
 * the poll's zone.
 */
export function PollResults(props: PollResultsProps) {
  return (
    <PollTimesScope>
      <PollResultsContent {...props} />
    </PollTimesScope>
  );
}

function PollResultsContent({
  options,
  participants,
  contactGroups,
  floating,
  canPick,
  savedView,
  savedSort,
}: {
  options: Option[];
  participants: Participant[];
  /** Null where the space can't use contacts. */
  contactGroups: ParticipantContactGroups | null;
  /** The poll's times float: shown as entered, not converted. */
  floating: boolean;
  /** Whether a date can still be picked: not once the poll is scheduled. */
  canPick: boolean;
  /** The view the host last picked; the URL's `view` overrides it. */
  savedView: View;
  /** The sort order the host last picked; the URL's `sort` overrides it. */
  savedSort: Sort;
}) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTime();
  const poll = usePoll();
  const searchParams = useSearchParams();
  // The router can restore a cached page whose props predate the last choice,
  // so the browser's cookie wins; on the server there is none to read.
  const [preferredView, setPreferredView] = React.useState(
    () => parseResultsView(Cookies.get(RESULTS_VIEW_COOKIE)) ?? savedView,
  );
  const [preferredSort, setPreferredSort] = React.useState(
    () => parseResultsSort(Cookies.get(RESULTS_SORT_COOKIE)) ?? savedSort,
  );
  // Held here because switching to the list unmounts the table.
  const [namesPreference, setNamesPreference] = React.useState<boolean>();
  const view: View =
    parseResultsView(searchParams.get("view")) ?? preferredView;
  const sort: Sort =
    parseResultsSort(searchParams.get("sort")) ?? preferredSort;
  /**
   * Saves a choice as the default for every poll and drops its URL override,
   * without a server round trip.
   */
  const savePreference = (
    cookie: string,
    searchParam: string,
    value: string,
  ) => {
    Cookies.set(cookie, value, {
      expires: 365,
      path: "/",
      sameSite: "lax",
    });
    const url = new URL(window.location.href);
    url.searchParams.delete(searchParam);
    window.history.replaceState(null, "", url);
  };
  const finalizeDialog = useDialog();
  const [pickedOptionId, setPickedOptionId] = React.useState<string>();

  const ranked = React.useMemo(
    () => rankOptionsByPopularity({ options, participants }),
    [options, participants],
  );
  const rows = React.useMemo(
    () =>
      sort === "popularity"
        ? ranked
        : [...ranked].sort(
            (a, b) => a.startTime.getTime() - b.startTime.getTime(),
          ),
    [ranked, sort],
  );

  const hasTimes = options.some((option) => option.duration > 0);
  // One duration for every option is stated in the poll details, so the end
  // time would only repeat it.
  const showEndTime =
    hasTimes &&
    !options.every((option) => option.duration === options[0]?.duration);
  const bestIds = bestOptionIds(ranked);
  const topOptions = ranked.filter((option) => bestIds.has(option.id));
  const _topOption = topOptions.length === 1 ? topOptions[0] : undefined;
  const pickLabel = canPick
    ? (option: TableOption) =>
        t("pollResultsPickDate", {
          defaultValue: "Pick {date}",
          date:
            option.duration > 0
              ? `${formatDateTime(
                  option.startTime,
                  "weekdayMonthDay",
                  optionZone(option, floating),
                )} ${formatDateTime(
                  option.startTime,
                  "time",
                  optionZone(option, floating),
                )}`
              : formatDateTime(
                  option.startTime,
                  "weekdayMonthDay",
                  optionZone(option, floating),
                ),
        })
    : undefined;
  /** `source` tells the finalize analytics which control opened it. */
  const onPick = canPick
    ? (option: TableOption, source?: string) => {
        posthog?.capture("poll_finalize:dialog_open", {
          source: source ?? "results_count",
          view,
          ...pollEventProperties({
            pollId: poll.id,
            spaceId: poll.spaceId,
          }),
        });
        setPickedOptionId(option.id);
        finalizeDialog.trigger();
      }
    : undefined;
  return (
    // The tab names the section; the card's header carries the count and controls.
    <section aria-label={t("pollResultsLabel", { defaultValue: "Results" })}>
      {/* Clips rather than hides its overflow: a hidden overflow is a scroll
          container, and the list's month rows stick to the page, not to it. */}
      <PollPanel className="overflow-clip *:[--card:inherit]">
        {/* The card's own header: how many responded, and how to view them. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-button-outline border-b px-(--panel-inset) py-3">
          <h2 className="font-medium text-sm">
            <Trans
              i18nKey="pollResultsResponseCount"
              defaults="{count, plural, =0 {No responses} one {1 response} other {# responses}}"
              values={{ count: participants.length }}
            />
          </h2>
          {rows.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                aria-label={t("pollResultsView", { defaultValue: "View" })}
                value={view}
                onValueChange={(value) => {
                  savePreference(RESULTS_VIEW_COOKIE, "view", value);
                  setPreferredView(value as View);
                  posthog?.capture("poll_page:results_view_change", {
                    ...pollEventProperties({
                      pollId: poll.id,
                      spaceId: poll.spaceId,
                    }),
                    view: value,
                    option_count: options.length,
                    participant_count: participants.length,
                  });
                }}
              >
                <ViewOption
                  value="list"
                  label={t("pollResultsViewList", { defaultValue: "List" })}
                >
                  <ListIcon aria-hidden="true" className="size-4" />
                </ViewOption>
                <ViewOption
                  value="table"
                  label={t("pollResultsViewTable", { defaultValue: "Table" })}
                >
                  <Table2Icon aria-hidden="true" className="size-4" />
                </ViewOption>
              </SegmentedControl>
              {ranked.length > 1 ? (
                <SegmentedControl
                  aria-label={t("pollResultsSort", { defaultValue: "Sort by" })}
                  value={sort}
                  onValueChange={(value) => {
                    savePreference(RESULTS_SORT_COOKIE, "sort", value);
                    setPreferredSort(value as Sort);
                    posthog?.capture("poll_page:results_sort_change", {
                      sort: value,
                      ...pollEventProperties({
                        pollId: poll.id,
                        spaceId: poll.spaceId,
                      }),
                    });
                  }}
                >
                  <SegmentedControlItem
                    value="popularity"
                    className="px-3 text-sm"
                  >
                    <Trans
                      i18nKey="pollResultsSortPopularity"
                      defaults="Popularity"
                    />
                  </SegmentedControlItem>
                  <SegmentedControlItem value="date" className="px-3 text-sm">
                    <Trans i18nKey="pollResultsSortDate" defaults="Date" />
                  </SegmentedControlItem>
                </SegmentedControl>
              ) : null}
            </div>
          ) : null}
        </div>
        {rows.length === 0 ? (
          <div className="p-(--panel-inset)">
            <PollSectionEmpty>
              <Trans
                i18nKey="pollResultsEmpty"
                defaults="This poll has no dates."
              />
            </PollSectionEmpty>
          </div>
        ) : view === "table" ? (
          <ResultsTable
            options={rows}
            participants={participants}
            contactGroups={contactGroups}
            floating={floating}
            hasTimes={hasTimes}
            bestIds={bestIds}
            showDuration={showEndTime}
            namesPreference={namesPreference}
            onNamesPreferenceChange={setNamesPreference}
            onPick={onPick}
          />
        ) : (
          <ResultsList
            options={rows}
            participants={participants}
            floating={floating}
            hasTimes={hasTimes}
            showEndTime={showEndTime}
            bestIds={bestIds}
            pickLabel={pickLabel}
            onPick={onPick}
          />
        )}
        {pickedOptionId ? (
          <FinalizeDialog
            {...finalizeDialog.dialogProps}
            optionId={pickedOptionId}
          />
        ) : null}
      </PollPanel>
    </section>
  );
}

/** An icon-only view option whose label also shows as a tooltip. */
function ViewOption({
  value,
  label,
  children,
}: {
  value: View;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SegmentedControlItem
            value={value}
            className="px-2"
            aria-label={label}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function PickButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        <CalendarCheckIcon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>
        <Trans i18nKey="pollResultsPickThisDate" defaults="Pick this date" />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Marks a best date (see bestOptionIds), the same ones the best date card
 * steps through. Passive: picking has its own control.
 */
export function BestMarker() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span />}
        tabIndex={0}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-amber-500/10 text-amber-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <StarIcon aria-hidden="true" className="size-3" />
        <span className="sr-only">
          <Trans i18nKey="pollStatsBestDate" defaults="Best date" />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <Trans i18nKey="pollStatsBestDate" defaults="Best date" />
      </TooltipContent>
    </Tooltip>
  );
}

/** Who answered one way, shown on hover over that answer's segment. */
function SegmentNames({
  ids,
  type,
  participantsById,
  segment,
}: {
  ids: string[];
  type: VoteType;
  participantsById: Map<string, { name: string; image: string | null }>;
  segment: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger delay={0} render={segment} />
      {/* Styled as a popover so the avatar list reads as it does in the
          breakdown, in both themes. */}
      <TooltipContent className="max-h-80 overflow-y-auto rounded-popup bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 dark:ring-foreground/20">
        <VoteBreakdownList
          entries={ids.flatMap((id) => {
            const participant = participantsById.get(id);
            return participant
              ? [
                  {
                    id,
                    name: participant.name,
                    image: participant.image,
                    vote: type,
                  },
                ]
              : [];
          })}
        />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Share of respondents available: yes first, then if need be, with the
 * grey piece standing for no. Hovering a segment names who answered that
 * way; the counts popover is the accessible route to the same list, so the
 * bar stays hidden from assistive technology.
 */
export function AvailabilityBar({
  yes,
  ifNeedBe,
  no,
  total,
  participantsById,
}: {
  yes: string[];
  ifNeedBe: string[];
  no: string[];
  total: number;
  participantsById: Map<string, { name: string; image: string | null }>;
}) {
  const rest = Math.max(total - yes.length - ifNeedBe.length, no.length);
  const remainder = (
    <div
      className="h-full min-w-1 basis-0 rounded-full bg-foreground/10"
      style={{ flexGrow: rest }}
    />
  );
  return (
    <StackedProgress aria-hidden="true" className="flex gap-0.5 bg-transparent">
      {yes.length > 0 ? (
        <SegmentNames
          ids={yes}
          type="yes"
          participantsById={participantsById}
          segment={
            <StackedProgressSegment
              className="min-w-1 basis-0 rounded-full bg-green-500"
              style={{ flexGrow: yes.length }}
            />
          }
        />
      ) : null}
      {ifNeedBe.length > 0 ? (
        <SegmentNames
          ids={ifNeedBe}
          type="ifNeedBe"
          participantsById={participantsById}
          segment={
            <StackedProgressSegment
              className="min-w-1 basis-0 rounded-full bg-amber-400"
              style={{ flexGrow: ifNeedBe.length }}
            />
          }
        />
      ) : null}
      {no.length > 0 ? (
        <SegmentNames
          ids={no}
          type="no"
          participantsById={participantsById}
          segment={remainder}
        />
      ) : rest > 0 ? (
        remainder
      ) : null}
    </StackedProgress>
  );
}

/** A month heading, shared by the list and the table. */
function MonthLabel({ month, year }: { month: string; year?: string }) {
  return (
    <span className="inline-flex gap-1 whitespace-nowrap text-muted-foreground text-xs uppercase">
      <span>{month}</span>
      {year ? <span>{year}</span> : null}
    </span>
  );
}

/** Weekday and day of the month, shared by the list and the table. */
function DayLabel({ weekday, day }: { weekday: string; day: string }) {
  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap">
      <span className="text-muted-foreground">{weekday}</span>
      <span className="font-medium tabular-nums">{day}</span>
    </span>
  );
}

/** Weekday and day number as two cells, under the month's heading. */
function OptionDay({
  option,
  floating,
}: {
  option: Option;
  floating: boolean;
}) {
  const { locale, timeZone } = useDateTimeConfig();
  const { weekday, day } = formatDateParts(option.startTime, {
    locale,
    timeZone: optionZone(option, floating).timeZone ?? timeZone ?? "UTC",
  });
  // Right aligned in its column, so the day numbers line up; phones read it
  // left aligned, like the rest of their two line rows.
  return (
    <span className="justify-self-end max-sm:justify-self-start">
      <DayLabel weekday={weekday} day={day} />
    </span>
  );
}

/**
 * Start, dash and end as three cells of the list's grid, so times align; just
 * the start when every option lasts as long.
 */
function OptionTime({
  option,
  floating,
  showEnd,
}: {
  option: Option;
  floating: boolean;
  showEnd: boolean;
}) {
  const { formatDateTime } = useDateTime();
  const zone = optionZone(option, floating);
  if (!showEnd) {
    return (
      <span className="whitespace-nowrap text-end tabular-nums max-sm:text-start">
        {option.duration > 0
          ? formatDateTime(option.startTime, "time", zone)
          : null}
      </span>
    );
  }
  if (option.duration === 0) {
    return (
      <>
        <span />
        <span />
        <span />
      </>
    );
  }
  const end = new Date(option.startTime.getTime() + option.duration * 60_000);
  return (
    <span className="col-span-3 grid grid-cols-subgrid gap-x-2 whitespace-nowrap text-muted-foreground tabular-nums max-sm:flex max-sm:gap-x-1.5">
      <span className="text-end text-foreground max-sm:text-start">
        {formatDateTime(option.startTime, "time", zone)}
      </span>
      <span>–</span>
      <span>{formatDateTime(end, "time", zone)}</span>
    </span>
  );
}

export type TableOption = Option & {
  votes: { yes: string[]; ifNeedBe: string[]; no: string[] };
};

type DateGroup<T extends Option> = {
  id: string;
  key: string;
  parts: { weekday: string; day: string; month: string; year: string };
  options: T[];
};

/**
 * Consecutive options that share a month or a day. Sorted by popularity, the
 * same day can head more than one group, so each is keyed by its first option.
 */
function groupOptions<T extends Option>(
  options: T[],
  {
    by,
    floating,
    locale,
    timeZone,
  }: {
    by: "month" | "day";
    floating: boolean;
    locale: string;
    timeZone: string | null | undefined;
  },
) {
  const groups: DateGroup<T>[] = [];
  for (const option of options) {
    const parts = formatDateParts(option.startTime, {
      locale,
      timeZone: optionZone(option, floating).timeZone ?? timeZone ?? "UTC",
    });
    const key =
      by === "month"
        ? `${parts.year}-${parts.month}`
        : `${parts.year}-${parts.month}-${parts.day}`;
    const last = groups.at(-1);
    if (last?.key === key) {
      last.options.push(option);
    } else {
      groups.push({ id: option.id, key, parts, options: [option] });
    }
  }
  return groups;
}

function useDateGroups<T extends Option>(
  options: T[],
  { floating, by }: { floating: boolean; by: "month" | "day" },
) {
  const { locale, timeZone } = useDateTimeConfig();
  return groupOptions(options, { by, floating, locale, timeZone });
}

/** The year only earns its place when the options span more than one. */
function spansYears(groups: DateGroup<Option>[]) {
  return new Set(groups.map((group) => group.parts.year)).size > 1;
}

/**
 * One row per option, grouped by month like the table's headings, each row
 * with its day and time like the table's columns. Each group's label sits to the left of its
 * first row, and every row shares one grid so dates, times and bars line up.
 * The month column has no gap after it, so row borders and the hover
 * highlight meet its divider; rows set their own gap between cells.
 */
function ResultsList({
  options,
  participants,
  floating,
  hasTimes,
  showEndTime,
  bestIds,
  pickLabel,
  onPick,
}: {
  options: TableOption[];
  participants: Participant[];
  floating: boolean;
  hasTimes: boolean;
  showEndTime: boolean;
  bestIds: Set<string>;
  /** Omitted once a date can no longer be picked. */
  pickLabel?: (option: TableOption) => string;
  /** `source` tells the finalize analytics which control opened it. */
  onPick?: (option: TableOption, source?: string) => void;
}) {
  const months = useDateGroups(options, { floating, by: "month" });
  const showYear = spansYears(months);
  const total = participants.length;
  const participantsById = new Map(participants.map((p) => [p.id, p]));

  const row = (option: TableOption) => {
    const label = pickLabel?.(option);
    const isBest = bestIds.has(option.id);
    return (
      <li
        key={option.id}
        className="col-span-full grid min-h-14 grid-cols-subgrid items-center gap-x-6 border-button-outline border-b py-3 pr-5 pl-4 last:border-b-0 hover:bg-foreground/[0.04] max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:py-3.5 max-sm:pr-2 max-sm:pl-(--panel-inset) dark:hover:bg-foreground/[0.02]"
      >
        {/* On phones a row is two lines with a grid of its own (see
            `columns`): the date and time across the first, then the bar with
            the count and pick button after it. */}
        <OptionDay option={option} floating={floating} />
        {hasTimes ? (
          // Its cells join the row's grid on wider screens; on phones they
          // run inline, left aligned, across the rest of the first line.
          <span className="contents max-sm:col-[2/-1] max-sm:flex">
            <OptionTime
              option={option}
              floating={floating}
              showEnd={showEndTime}
            />
          </span>
        ) : null}
        <div className="max-sm:col-[1/3] max-sm:row-start-2">
          <AvailabilityBar
            yes={option.votes.yes}
            ifNeedBe={option.votes.ifNeedBe}
            no={option.votes.no}
            total={total}
            participantsById={participantsById}
          />
        </div>
        {/* On phones the count and pick button hang into the row's padding,
            so their full size targets don't make the second line tall. */}
        <span className="flex items-center justify-end gap-2 max-sm:col-3 max-sm:row-start-2 max-sm:-my-1.5">
          {/* A slot either way, so counts stay aligned down the list. */}
          <span className="flex size-5 items-center justify-center">
            {isBest ? <BestMarker /> : null}
          </span>
          <AvailabilityPopover
            option={option}
            participants={participants}
            floating={floating}
            highlight={isBest}
            onFinalize={onPick ? () => onPick(option) : undefined}
          />
        </span>
        {onPick && label ? (
          <span className="max-sm:col-4 max-sm:row-start-2 max-sm:-my-1.5">
            <PickButton
              label={label}
              onClick={() => onPick(option, "results_star")}
            />
          </span>
        ) : null}
      </li>
    );
  };

  const columns = ({ phone }: { phone: boolean }) =>
    (phone
      ? [
          // The month is a row of its own. The day, then the time running
          // to the edge; under them the bar, the count and the pick button.
          "auto",
          "minmax(0,1fr)",
          "auto",
          ...(onPick ? ["auto"] : []),
        ]
      : [
          // Month, then the day.
          "auto",
          "auto",
          ...(showEndTime
            ? ["auto", "auto", "auto"]
            : hasTimes
              ? ["auto"]
              : []),
          "minmax(3rem,1fr)",
          "auto",
          ...(onPick ? ["auto"] : []),
        ]
    ).join(" ");

  return (
    // Phones get no side scroll, which would trap the sticky month rows; the
    // two line rows fit instead.
    <div className="sm:overflow-x-auto sm:overscroll-x-none">
      <ol
        className="grid grid-cols-(--list-cols) text-sm max-sm:grid-cols-(--list-cols-phone)"
        style={
          {
            "--list-cols": columns({ phone: false }),
            "--list-cols-phone": columns({ phone: true }),
          } as React.CSSProperties
        }
      >
        {months.map((month) => (
          <li
            key={month.id}
            className="col-span-full grid grid-cols-subgrid border-button-outline border-b last:border-b-0"
          >
            {/* Runs the group's height; the label sits level with its first
                option. On phones it is its own row instead, stuck under the
                page's top bar (h-12) while the month scrolls by, so every row
                under it reads as part of it. */}
            <div className="border-button-outline border-r px-5 max-sm:sticky max-sm:top-12 max-sm:z-10 max-sm:col-span-full max-sm:border-r-0 max-sm:border-b max-sm:bg-gray-50 max-sm:px-(--panel-inset) max-sm:dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]">
              <div className="flex h-16 items-center max-sm:h-8">
                <MonthLabel
                  month={month.parts.month}
                  year={showYear ? month.parts.year : undefined}
                />
              </div>
            </div>
            <ol className="col-[2/-1] grid grid-cols-subgrid max-sm:col-span-full">
              {month.options.map(row)}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}

type TableProps = {
  options: TableOption[];
  participants: Participant[];
  floating: boolean;
  hasTimes: boolean;
  bestIds: Set<string>;
};

function votesByOption(participant: Participant) {
  return new Map(participant.votes.map((vote) => [vote.optionId, vote.type]));
}

/**
 * The participant's avatar, with the name beside it when expanded and in a
 * tooltip when not. Opens a menu with their note, when and how they
 * responded, and their actions.
 */
function ParticipantCell({
  participant,
  contactGroups,
  expanded,
}: {
  participant: Participant;
  contactGroups: ParticipantContactGroups | null;
  expanded: boolean;
}) {
  const { t } = useTranslation();
  const newGroupDialog = useDialog();
  const deleteDialog = useDialog();
  const hasNote = Boolean(participant.note);
  return (
    <>
      <DropdownMenu>
        <Tooltip disabled={expanded}>
          <TooltipTrigger
            delay={0}
            render={
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className={cn(
                      "-mx-2 -my-1 flex min-w-0 items-center gap-2 rounded-control-sm px-2 py-1 text-start hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-primary data-popup-open:bg-foreground/5",
                      // Fills the cell, so a long name truncates inside the column
                      // instead of running past its edge.
                      expanded && "w-[calc(100%+0.75rem)]",
                    )}
                    // Set when expanded too: phones hide the name until
                    // hydration.
                    aria-label={
                      hasNote
                        ? t("pollResultsParticipantWithNote", {
                            defaultValue: "{name}, left a note",
                            name: participant.name,
                          })
                        : participant.name
                    }
                  />
                }
              />
            }
          >
            <span className="relative inline-flex shrink-0">
              <OptimizedAvatarImage
                size="sm"
                name={participant.name}
                src={participant.image ?? undefined}
              />
            </span>
            {expanded ? (
              <span
                data-slot="participant-name"
                className="flex min-w-0 items-center gap-2"
              >
                <span className="min-w-0 truncate">{participant.name}</span>
                {hasNote ? (
                  <MessageSquareTextIcon
                    aria-label={t("pollResultsLeftNote", {
                      defaultValue: "Left a note",
                    })}
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                ) : null}
              </span>
            ) : null}
          </TooltipTrigger>
          {/* Beside the avatar, so it doesn't cover the next one down. */}
          <TooltipContent side="right">{participant.name}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-72">
          <div className="flex flex-col gap-3 p-2">
            <div className="flex items-center gap-3">
              <OptimizedAvatarImage
                size="md"
                name={participant.name}
                src={participant.image ?? undefined}
              />
              <div className="min-w-0">
                <p className="truncate font-medium text-sm">
                  {participant.name}
                </p>
                <p className="flex items-center gap-2 text-muted-foreground text-xs">
                  {participant.viaInvite ? (
                    <Trans
                      i18nKey="overviewViaInvite"
                      defaults="Email invite"
                    />
                  ) : (
                    <Trans i18nKey="overviewViaLink" defaults="Shared link" />
                  )}
                  <span aria-hidden="true">·</span>
                  <RelativeTime value={participant.respondedAt} />
                </p>
              </div>
            </div>
            {participant.note ? (
              <div className="text-sm">
                <ChatBubble>{participant.note}</ChatBubble>
              </div>
            ) : null}
          </div>
          <DropdownMenuSeparator />
          <EditResponseMenuItem editUrl={participant.editUrl} />
          <CopyEditLinkMenuItem
            editUrl={participant.editUrl}
            participantName={participant.name}
          />
          <AddToContactsMenuItem
            participantId={participant.id}
            email={participant.email}
          />
          <ParticipantContactGroupsSubmenu
            participantId={participant.id}
            email={participant.email}
            contactGroups={contactGroups}
            onNewGroup={() => newGroupDialog.trigger()}
          />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <TrashIcon />
            <Trans i18nKey="delete" defaults="Delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewParticipantContactGroupDialog
        {...newGroupDialog.dialogProps}
        participantId={participant.id}
      />
      <DeleteParticipantModal
        {...deleteDialog.dialogProps}
        participantId={participant.id}
        participantName={participant.name}
      />
    </>
  );
}

const smallScreenQuery = "(width < 40rem)";

function subscribeToSmallScreen(onChange: () => void) {
  const query = window.matchMedia(smallScreenQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Below the `sm` breakpoint. False on the server, which can't know. */
function useIsSmallScreen() {
  return React.useSyncExternalStore(
    subscribeToSmallScreen,
    () => window.matchMedia(smallScreenQuery).matches,
    () => false,
  );
}

/** Shows or hides names in the participant column. */
function ExpandNamesButton({
  expanded,
  onToggle,
}: {
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const label = expanded
    ? t("pollResultsTableCollapse", { defaultValue: "Collapse" })
    : t("pollResultsTableExpand", { defaultValue: "Expand" });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={label}
            aria-pressed={expanded}
            onClick={onToggle}
          />
        }
      >
        {expanded ? (
          <ChevronsLeftIcon aria-hidden="true" />
        ) : (
          <ChevronsRightIcon aria-hidden="true" />
        )}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A cell's answer as a tile inset from the grid lines; no answer and "no"
 * stay plain.
 */
const cellTint = {
  yes: {
    base: "bg-green-50 dark:bg-green-500/10",
    hover: "group-hover/row:bg-green-100 dark:group-hover/row:bg-green-500/15",
    active: "bg-green-100 dark:bg-green-500/15",
  },
  ifNeedBe: {
    base: "bg-amber-50 dark:bg-amber-500/10",
    hover: "group-hover/row:bg-amber-100 dark:group-hover/row:bg-amber-500/15",
    active: "bg-amber-100 dark:bg-amber-500/15",
  },
};

/**
 * Everyone's answer to every option as a grid: participants down the side,
 * options across the top in the current sort order, the best columns tinted.
 * Runs edge to edge in its section and scrolls sideways with names pinned.
 */
function ResultsTable({
  options,
  participants,
  contactGroups,
  floating,
  bestIds,
  showDuration,
  namesPreference,
  onNamesPreferenceChange,
  onPick,
}: TableProps & {
  contactGroups: ParticipantContactGroups | null;
  /** Only when options differ in length; a shared one is in the details. */
  showDuration: boolean;
  /** Unset until toggled: names show unless they would crowd out the dates. */
  namesPreference?: boolean;
  onNamesPreferenceChange: (expanded: boolean) => void;
  /** `source` tells the finalize analytics which control opened it. */
  onPick?: (option: TableOption, source?: string) => void;
}) {
  const { formatDateTime } = useDateTime();
  const { locale, timeZone } = useDateTimeConfig();
  // The column under the pointer is highlighted top to bottom.
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const poll = usePoll();
  const isSmallScreen = useIsSmallScreen();
  const namesExpanded = namesPreference ?? !isSmallScreen;
  // Month headings span the consecutive options they share.
  const monthGroups = useDateGroups(options, { floating, by: "month" });
  const showYear = spansYears(monthGroups);
  return (
    // Scrolls both ways inside a bounded height, so the header rows can stay
    // pinned while the participants scroll under them.
    <div className="relative isolate max-h-[70vh] overflow-auto overscroll-x-none">
      <table
        onMouseLeave={() => setHoveredId(null)}
        className="w-full border-separate border-spacing-0 text-sm [&_tbody_tr:last-child>*]:border-b-0 [&_td]:border-button-outline [&_th]:border-button-outline [&_th]:font-normal"
      >
        <thead>
          <tr>
            <th
              rowSpan={2}
              className={cn(
                "sticky top-0 left-0 z-30 w-px border-r border-b bg-gray-50 px-3 pb-3 align-bottom dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]",
                namesExpanded ? "text-end" : "text-center",
              )}
            >
              {participants.length > 0 ? (
                <ExpandNamesButton
                  expanded={namesExpanded}
                  onToggle={() => {
                    if (!namesExpanded) {
                      posthog?.capture("poll_page:names_expand", {
                        ...pollEventProperties({
                          pollId: poll.id,
                          spaceId: poll.spaceId,
                        }),
                      });
                    }
                    onNamesPreferenceChange(!namesExpanded);
                  }}
                />
              ) : null}
            </th>
            {monthGroups.map((group) => (
              <th
                key={group.id}
                scope="colgroup"
                colSpan={group.options.length}
                className="sticky top-0 z-20 h-11 border-r border-b bg-card px-4 text-start last:border-r-0 dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]"
              >
                <MonthLabel
                  month={group.parts.month}
                  year={showYear ? group.parts.year : undefined}
                />
              </th>
            ))}
          </tr>
          <tr>
            {options.map((option) => {
              const zone = optionZone(option, floating).timeZone ?? timeZone;
              const end = new Date(
                option.startTime.getTime() + option.duration * 60_000,
              );
              const { weekday, day } = formatDateParts(option.startTime, {
                locale,
                timeZone: zone ?? "UTC",
              });
              return (
                <th
                  key={option.id}
                  scope="col"
                  onMouseEnter={() => setHoveredId(option.id)}
                  className={cn(
                    // Pinned under the month row; solid, so rows scroll under it.
                    "sticky top-11 z-20 border-r border-b px-4 py-3 text-center align-top last:border-r-0",
                    hoveredId === option.id
                      ? "bg-[color-mix(in_oklab,var(--color-foreground)_4%,var(--color-card))] dark:bg-[color-mix(in_oklab,var(--color-foreground)_5%,var(--color-background))]"
                      : "bg-card dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]",
                  )}
                >
                  <span className="flex flex-col items-center gap-1">
                    {/* Star-sized tracks on both sides keep the date centered. */}
                    <span className="grid grid-cols-[--spacing(5)_auto_--spacing(5)] items-center gap-1.5">
                      <span className="col-start-2 whitespace-nowrap">
                        <span className="text-muted-foreground">{weekday}</span>{" "}
                        <span className="font-medium tabular-nums">{day}</span>
                      </span>
                      {bestIds.has(option.id) ? (
                        <span className="flex justify-self-start">
                          <BestMarker />
                        </span>
                      ) : null}
                    </span>
                    {option.duration > 0 ? (
                      <span className="flex flex-col items-center gap-1 whitespace-nowrap text-xs tabular-nums">
                        <span>
                          {formatDateTime(option.startTime, "time", {
                            timeZone: zone,
                          })}
                        </span>
                        {showDuration ? (
                          <Tooltip>
                            <TooltipTrigger
                              delay={0}
                              className="flex items-center gap-x-1 text-muted-foreground text-xs"
                            >
                              <ClockIcon
                                aria-hidden="true"
                                className="size-3"
                              />
                              {formatDuration(option.duration, locale)}
                            </TooltipTrigger>
                            <TooltipContent className="text-xs">
                              {formatDateTime(option.startTime, "time", {
                                timeZone: zone,
                              })}
                              {" - "}
                              {formatDateTime(end, "time", {
                                timeZone: zone,
                              })}
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {participants.length === 0 ? (
            <tr>
              <th
                scope="row"
                className="sticky left-0 z-10 border-r bg-gray-50 px-5 py-3 dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]"
              >
                <span className="inline-block size-5" />
              </th>
              <td colSpan={options.length} className="px-5 py-10">
                <EmptyState>
                  <EmptyStateIcon>
                    <UsersIcon />
                  </EmptyStateIcon>
                  <EmptyStateTitle>
                    <Trans
                      i18nKey="pollResultsTableEmpty"
                      defaults="No responses yet"
                    />
                  </EmptyStateTitle>
                  <EmptyStateDescription>
                    <Trans
                      i18nKey="pollResultsTableEmptyDescription"
                      defaults="Share the poll to start collecting responses."
                    />
                  </EmptyStateDescription>
                </EmptyState>
              </td>
            </tr>
          ) : null}
          {participants.map((participant) => {
            const votes = votesByOption(participant);
            return (
              // The row under the pointer is highlighted across, as the
              // column is down.
              <tr key={participant.id} className="group/row">
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 border-r border-b bg-gray-50 px-5 py-3 text-start font-normal group-hover/row:bg-gray-100 dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))] dark:group-hover/row:bg-[color-mix(in_oklab,var(--color-foreground)_5%,var(--color-background))]",
                    namesExpanded &&
                      (namesPreference
                        ? "w-48 min-w-48 max-w-48"
                        : // The server renders names for every screen, so
                          // phones hide them until hydration collapses them.
                          "max-sm:**:data-[slot=participant-name]:hidden sm:w-48 sm:min-w-48 sm:max-w-48"),
                  )}
                >
                  <ParticipantCell
                    participant={participant}
                    contactGroups={contactGroups}
                    expanded={namesExpanded}
                  />
                </th>
                {options.map((option) => {
                  const vote = votes.get(option.id);
                  const tint =
                    vote === "yes" || vote === "ifNeedBe"
                      ? cellTint[vote]
                      : undefined;
                  return (
                    <td
                      key={option.id}
                      onMouseEnter={() => setHoveredId(option.id)}
                      className={cn(
                        "relative border-r border-b text-center last:border-r-0 group-hover/row:bg-foreground/[0.04] dark:group-hover/row:bg-foreground/[0.02]",
                        hoveredId === option.id &&
                          "bg-foreground/[0.04] dark:bg-foreground/[0.02]",
                      )}
                    >
                      {tint ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute inset-0.5",
                            tint.base,
                            tint.hover,
                            hoveredId === option.id && tint.active,
                          )}
                        />
                      ) : null}
                      <span className="relative inline-flex">
                        <VoteIcon type={votes.get(option.id)} />
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {participants.length > 0 ? (
          <tfoot>
            <tr>
              <th
                scope="row"
                className="sticky left-0 z-10 border-t border-r bg-gray-50 px-5 py-3 text-start font-normal text-muted-foreground dark:bg-[color-mix(in_oklab,var(--color-foreground)_3%,var(--color-background))]"
              >
                <span className="sr-only">
                  <Trans
                    i18nKey="pollResultsTableAvailable"
                    defaults="Available"
                  />
                </span>
              </th>
              {options.map((option) => {
                const isBest = bestIds.has(option.id);
                return (
                  <td
                    key={option.id}
                    onMouseEnter={() => setHoveredId(option.id)}
                    className={cn(
                      "border-t border-r px-2 py-3 last:border-r-0",
                      hoveredId === option.id &&
                        "bg-foreground/[0.04] dark:bg-foreground/[0.02]",
                    )}
                  >
                    <span className="flex flex-col items-center gap-1">
                      {participants.length > 0 ? (
                        <AvailabilityPopover
                          option={option}
                          participants={participants}
                          floating={floating}
                          highlight={isBest}
                          onFinalize={onPick ? () => onPick(option) : undefined}
                        />
                      ) : null}
                    </span>
                  </td>
                );
              })}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
