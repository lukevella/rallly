"use client";

import { cn } from "@rallly/ui";
import type {
  CalendarView,
  EventCalendarApi,
  EventCalendarOccurrence,
  EventCalendarProposedUpdate,
  EventCalendarSlotDraft,
  EventCalendarSlotInfo,
  EventCalendarUpdateResult,
} from "@rallly/ui/event-calendar";
import {
  EventCalendar,
  EventCalendarContent,
  EventCalendarDayView,
  EventCalendarWeekView,
  useEventCalendar,
  useEventCalendarNavigation,
  useEventCalendarSelector,
  useNow,
} from "@rallly/ui/event-calendar";
import { TriangleAlertIcon } from "lucide-react";
import React from "react";
import { createBreakpoint } from "react-use";
import type { BusyTime } from "@/features/calendars/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTime, useDateTimeConfig } from "@/lib/datetime/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

import DateNavigationToolbar from "./date-navigation-toolbar";
import type { DateTimePickerProps, TimeOption } from "./types";
import { hasConflict } from "./utils";
import {
  busyBlocksOn,
  busyEventsToEvents,
  busyTimesToFloating,
  DURATION_CAP_MINUTES,
  dateToFloating,
  durationMinutes,
  FLOATING_TIME_ZONE,
  floatingToDate,
  floatingToInstant,
  instantToFloating,
  isDuplicate,
  optionsToEvents,
  pastEndIn,
  skippedMinuteRanges,
  slotToTimeOption,
  startExistsIn,
} from "./week-calendar-utils";

const useDevice = createBreakpoint({ desktop: 720, mobile: 360 });

// The week/day picker only creates timed slots; all-day (date) options are a
// month-view concept. The all-day lane is there only while the organizer's own
// calendar has something to show in it. The grid decides what goes in the lane,
// so ask the grid.
function useHasAllDayEvents() {
  const { internals } = useEventCalendar();
  return useEventCalendarSelector(() =>
    [...internals.getIndex().byDay.values()].some(
      ({ allDay }) => allDay.length > 0,
    ),
  );
}

// The lane comes and goes within one component: swapping components would
// remount the grid and lose its scroll position.
const WeekView = () => (
  <EventCalendarWeekView showAllDay={useHasAllDayEvents()} />
);
const DayView = () => (
  <EventCalendarDayView showAllDay={useHasAllDayEvents()} />
);
const VIEW_COMPONENTS = { week: WeekView, day: DayView };

const CLASS_NAMES = {
  // An outline on all sides reads as a time that was picked. A filled block
  // would look like a booking, and like the organizer's own events. The color
  // is the primary one unless the event has its own.
  event:
    "not-data-static:bg-[color-mix(in_oklab,var(--ec-event-color)_8%,var(--color-card))] not-data-static:text-(--ec-event-color) not-data-static:inset-ring not-data-static:inset-ring-(--ec-event-color) not-data-static:hover:bg-[color-mix(in_oklab,var(--ec-event-color)_16%,var(--color-card))] dark:not-data-static:bg-[color-mix(in_oklab,var(--ec-event-color)_14%,var(--color-card))] dark:not-data-static:hover:bg-[color-mix(in_oklab,var(--ec-event-color)_24%,var(--color-card))]",
  timeGutterLabel: "text-xs tabular-nums",
  allDayLabel: "text-xs",
};

const getInstant = () => new Date();

// The date picker works in local dates; the grid in floating UTC ones.
const floatingToLocalDay = (date: Date) =>
  new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

function CalendarToolbar({
  now,
  earliestOption,
  onNavigate,
}: {
  now: Date;
  earliestOption?: Date;
  /** Shows the week holding this floating date. */
  onNavigate: (date: Date) => void;
}) {
  const { title, next, prev, today, isToday, activeRange } =
    useEventCalendarNavigation();
  const { formatDateTime, formatDateTimeRange } = useDateTime();
  const { start } = activeRange;
  // An edited poll can hold past options, which must stay reachable.
  const earliest =
    earliestOption && earliestOption < now ? earliestOption : now;
  const lastDay = new Date(activeRange.end.getTime() - 1);
  const getLabel = () => {
    // The day view on phones names its one day.
    if (start.getUTCDate() === lastDay.getUTCDate()) {
      return title;
    }
    // Short months keep the label close to one width. A week across two
    // months names both, without the year.
    return start.getUTCMonth() === lastDay.getUTCMonth()
      ? formatDateTime(start, "monthYearShort", {
          timeZone: FLOATING_TIME_ZONE,
        })
      : formatDateTimeRange(start, lastDay, "monthShort", {
          timeZone: FLOATING_TIME_ZONE,
        });
  };
  return (
    <DateNavigationToolbar
      label={getLabel()}
      date={floatingToLocalDay(start)}
      today={floatingToLocalDay(now)}
      minDate={floatingToLocalDay(earliest)}
      onSelectDate={(day) =>
        onNavigate(
          new Date(
            Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12),
          ),
        )
      }
      onPrevious={prev}
      onNext={next}
      onToday={today}
      showToday={!isToday}
      canGoBack={earliest < start}
    />
  );
}

const WeekCalendar: React.FunctionComponent<
  DateTimePickerProps & {
    /** Shown on the grid. They can still be picked. */
    busyTimes?: BusyTime[];
  }
> = ({
  options,
  onNavigate,
  date,
  onChange,
  duration = 60,
  onChangeDuration,
  timeZone: pollTimeZone,
  busyTimes,
  scrollToTime,
}) => {
  const { t } = useTranslation();
  const { weekStart, timeZone } = useDateTimeConfig();
  const viewerTimeZone = timeZone ?? getBrowserTimeZone();
  const { formatDateTime, formatDateTimeRange } = useDateTime();

  // The grid runs on floating time in the poll's time zone, so today, the now
  // line and past times follow that zone's clock. A floating poll has no zone
  // and uses the viewer's. The shared navigation date is always the viewer's.
  const clockTimeZone = pollTimeZone ?? viewerTimeZone;
  const getNow = React.useCallback(
    () => instantToFloating(new Date(), clockTimeZone),
    [clockTimeZone],
  );
  const now = useNow(getInstant);
  const nowFloating = instantToFloating(now, clockTimeZone);
  const floatingDate = React.useMemo(
    () => (date ? instantToFloating(date, viewerTimeZone) : undefined),
    [date, viewerTimeZone],
  );
  const handleNavigate = (next: Date) =>
    onNavigate(floatingToInstant(next, viewerTimeZone));

  // A slot starting in the hour the poll's clocks skip when they spring
  // forward would silently shift on save, so it can't be picked. The skipped
  // hour is drawn as a disabled band that takes the pointer itself.
  const startExists = (option: TimeOption) =>
    !pollTimeZone || startExistsIn(option, pollTimeZone);
  // Past times can't be picked either. The shading ends at the same time.
  const getPastEnd = (instant: Date) =>
    pollTimeZone
      ? pastEndIn(instant, pollTimeZone)
      : instantToFloating(instant, viewerTimeZone);
  const pastEnd = getPastEnd(now);
  const isPast = (option: TimeOption) =>
    floatingToDate(option.start) < getPastEnd(new Date());
  const isAvailable = (option: TimeOption) =>
    startExists(option) && !isPast(option);
  const isAvailableSlot = (start: Date, end: Date) =>
    isAvailable(slotToTimeOption(start, end));

  // An option dropped on the all-day lane would turn into a whole day. Resizing
  // the end of an option that has started leaves its start alone.
  const canUpdate = ({
    occurrence,
    start,
    end,
    allDay,
  }: EventCalendarProposedUpdate) =>
    !allDay &&
    (occurrence?.start.getTime() === start.getTime()
      ? startExists(slotToTimeOption(start, end))
      : isAvailableSlot(start, end));

  const apiRef = React.useRef<EventCalendarApi | null>(null);
  const hasScrolledRef = React.useRef(false);

  const optionEvents = React.useMemo(() => optionsToEvents(options), [options]);
  const earliestOption = optionEvents.reduce<Date | undefined>(
    (earliest, { start }) => (!earliest || start < earliest ? start : earliest),
    undefined,
  );

  const floatingBusyTimes = React.useMemo(
    () => busyTimesToFloating(busyTimes ?? [], clockTimeZone),
    [busyTimes, clockTimeZone],
  );
  const busyEvents = React.useMemo(
    () => busyEventsToEvents(floatingBusyTimes),
    [floatingBusyTimes],
  );
  const untitledBusyTimes = floatingBusyTimes.filter(({ event }) => !event);
  const isConflict = React.useCallback(
    ({ start, end }: { start: Date; end: Date }) =>
      hasConflict(slotToTimeOption(start, end), {
        busyTimes: busyTimes ?? [],
        timeZone: pollTimeZone,
        viewerTimeZone,
        now,
      }),
    [busyTimes, pollTimeZone, viewerTimeZone, now],
  );
  const events = React.useMemo(
    () => [
      ...optionEvents
        .filter((event) => !event.allDay)
        .map((event) =>
          isConflict(event)
            ? {
                ...event,
                color: "var(--color-amber-500)",
                // Names the block, which only shows a color and an icon for it.
                title: t("weekCalendarConflict", { defaultValue: "Conflict" }),
              }
            : event,
        ),
      ...busyEvents,
    ],
    [optionEvents, busyEvents, isConflict, t],
  );

  const defaultView = useDevice() === "mobile" ? "day" : "week";

  // The form works in naive local times; format in the render-frame zone.
  const formatTime = React.useCallback(
    (time: Date) =>
      formatDateTime(time, "time", { timeZone: FLOATING_TIME_ZONE }),
    [formatDateTime],
  );

  const i18n = React.useMemo(
    () => ({
      labels: { allDay: t("allDay", { defaultValue: "All day" }) },
      functions: {
        formatTitle: (
          _view: CalendarView,
          ctx: { activeRange: { start: Date; end: Date } },
        ) =>
          formatDateTimeRange(
            ctx.activeRange.start,
            // activeRange.end is an exclusive midnight boundary
            new Date(ctx.activeRange.end.getTime() - 1),
            "date",
            {
              timeZone: FLOATING_TIME_ZONE,
            },
          ),
        formatEventTime: (start: Date, _end: Date, allDay: boolean) =>
          allDay ? "" : formatTime(start),
        formatDayRange: (range: { start: Date; end: Date }) =>
          formatDateTimeRange(
            range.start,
            new Date(range.end.getTime() - 1),
            "monthDay",
            { timeZone: FLOATING_TIME_ZONE },
          ),
      },
    }),
    [formatDateTimeRange, formatTime, t],
  );

  // Scroll to the requested time, or else the earliest pre-existing slot,
  // exactly once, on mount, so the calendar opens on the user's options. Slots the user adds
  // interactively must NOT trigger this — otherwise the first slot they select
  // gets yanked to the top of the viewport.
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only, reads latest options
  React.useEffect(() => {
    hasScrolledRef.current = true;
    // `options` is in selection order, not chronological, so pick the earliest
    // slot by start time. The naive `YYYY-MM-DDTHH:mm:ss` strings are
    // fixed-width, so lexicographic min equals chronological min.
    const earliestSlot = options.reduce<TimeOption | undefined>(
      (earliest, option) =>
        option.type === "timeSlot" &&
        (!earliest || option.start < earliest.start)
          ? option
          : earliest,
      undefined,
    );
    const target = scrollToTime ?? earliestSlot?.start;
    if (target) {
      apiRef.current?.scrollToTime(floatingToDate(target));
    }
  }, []);

  const handleSelectSlot = (slot: EventCalendarSlotDraft) => {
    // The all-day lane is a timed picker's dead zone: it would commit
    // midnight-to-midnight garbage slots. rbc hid this row entirely.
    if (slot.allDay) {
      return;
    }
    const candidate = slotToTimeOption(slot.start, slot.end);
    if (!isAvailable(candidate)) {
      return;
    }
    const diff = durationMinutes(slot.start, slot.end);
    if (diff < DURATION_CAP_MINUTES) {
      onChangeDuration(diff);
    }
    if (!isDuplicate(options, candidate)) {
      onChange([...options, candidate]);
    }
  };

  const handleSlotClick = (slot: EventCalendarSlotInfo) => {
    if (slot.allDay) {
      return;
    }
    const start = slot.date;
    const end = new Date(start.getTime() + (duration || 60) * 60 * 1000);
    const candidate = slotToTimeOption(start, end);
    if (!isAvailable(candidate)) {
      return;
    }
    if (!isDuplicate(options, candidate)) {
      onChange([...options, candidate]);
    }
  };

  const handleEventClick = (occurrence: EventCalendarOccurrence) => {
    const clicked = slotToTimeOption(occurrence.start, occurrence.end);
    onChange(
      options.filter(
        (option) =>
          !(
            option.type === "timeSlot" &&
            option.start === clicked.start &&
            option.end === clicked.end
          ),
      ),
    );
  };

  const handleEventUpdate = (
    update: EventCalendarProposedUpdate,
  ): EventCalendarUpdateResult => {
    if (!update.occurrence || !canUpdate(update)) {
      return false;
    }
    const oldOption = slotToTimeOption(
      update.occurrence.start,
      update.occurrence.end,
    );
    const newOption = slotToTimeOption(update.start, update.end);

    const duplicatesAnother = options.some(
      (option) =>
        option.type === "timeSlot" &&
        option.start === newOption.start &&
        option.end === newOption.end &&
        !(option.start === oldOption.start && option.end === oldOption.end),
    );
    if (duplicatesAnother) {
      return false;
    }

    if (update.source.startsWith("resize")) {
      const diff = durationMinutes(update.start, update.end);
      if (diff < DURATION_CAP_MINUTES) {
        onChangeDuration(diff);
      }
    }

    onChange(
      options.map((option) =>
        option.type === "timeSlot" &&
        option.start === oldOption.start &&
        option.end === oldOption.end
          ? newOption
          : option,
      ),
    );

    return true;
  };

  return (
    <div key={defaultView} className="relative h-150 lg:h-180">
      <EventCalendar
        className="absolute inset-0"
        apiRef={apiRef}
        events={events}
        date={floatingDate}
        onDateChange={handleNavigate}
        defaultView={defaultView}
        views={["week", "day"]}
        timeZone={FLOATING_TIME_ZONE}
        getNow={getNow}
        canSelectSlot={(slot) =>
          !slot.allDay && isAvailableSlot(slot.start, slot.end)
        }
        canDropEvent={canUpdate}
        weekStartsOn={weekStart as 0 | 1 | 2 | 3 | 4 | 5 | 6}
        slotDuration={15}
        snapDuration={30}
        i18n={i18n}
        classNames={CLASS_NAMES}
        renderTimeGutterSlot={({ time, hour, minute }) =>
          // The engine's default gutter uses date-fns with its own format
          // string, ignoring our 12h/24h preference. Render the hour label with
          // our Intl formatter instead. Suppress the day-start label (hour 0),
          // matching the default's top-edge suppression.
          hour === 0 && minute === 0 ? null : formatTime(time)
        }
        renderDayColumnBackground={({ day, boundsStartMin, boundsEndMin }) => {
          const pastEndMin = Math.min(
            boundsEndMin,
            (pastEnd.getTime() - day.getTime()) / 60_000,
          );
          const past =
            pastEndMin > boundsStartMin ? (
              <div
                aria-hidden
                className="pointer-events-auto absolute inset-x-0 top-0 cursor-not-allowed bg-muted/70"
                style={{
                  height: `calc(var(--ec-hour-height) * ${(pastEndMin - boundsStartMin) / 60})`,
                }}
              />
            ) : null;
          const skipped = pollTimeZone
            ? skippedMinuteRanges(
                dateToFloating(day).slice(0, 10),
                pollTimeZone,
              ).map(([start, end]) => (
                <div
                  key={start}
                  className="pointer-events-auto absolute inset-x-0 cursor-not-allowed overflow-hidden border-y border-dashed bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-border)_6px_7px)] bg-muted px-1.5 py-0.5 text-muted-foreground text-xs"
                  style={{
                    top: `calc(var(--ec-hour-height) * ${(start - boundsStartMin) / 60})`,
                    height: `calc(var(--ec-hour-height) * ${(end - start) / 60})`,
                  }}
                  title={t("weekCalendarClocksGoForwardHelp", {
                    defaultValue:
                      "Clocks in {timeZone} skip this time when they go forward",
                    timeZone: pollTimeZone,
                  })}
                >
                  <Trans
                    i18nKey="weekCalendarClocksGoForward"
                    defaults="Clocks go forward"
                  />
                </div>
              ))
            : null;
          const busy = busyBlocksOn(day, untitledBusyTimes).map(
            ({ start, end, calendar, lane, lanes }) => (
              <div
                key={`${calendar.id}:${start}`}
                data-slot="busy-time"
                className="absolute overflow-hidden border-(--busy-color) border-l-2 bg-[color-mix(in_oklab,var(--busy-color)_20%,transparent)] px-1.5 text-muted-foreground text-xs"
                style={
                  {
                    "--busy-color": calendar.color ?? "var(--color-gray-400)",
                    left: `${(lane / lanes) * 100}%`,
                    width: `${100 / lanes}%`,
                    top: `calc(var(--ec-hour-height) * ${(start - boundsStartMin) / 60})`,
                    height: `calc(var(--ec-hour-height) * ${(end - start) / 60})`,
                  } as React.CSSProperties
                }
              >
                <Trans i18nKey="weekCalendarBusy" defaults="Busy" />
              </div>
            ),
          );
          return (
            <>
              {busy}
              {past}
              {skipped}
            </>
          );
        }}
        slotHoverPreview={{
          durationMinutes: duration || 60,
          render: ({ start, end }) =>
            isAvailableSlot(start, end) ? (
              <div className="h-full overflow-hidden rounded-md border border-primary/50 border-dashed bg-card/90 px-1.5 py-0.5 text-primary text-xs">
                {formatDateTimeRange(start, end, "time", {
                  timeZone: FLOATING_TIME_ZONE,
                })}
              </div>
            ) : null,
        }}
        onSelectSlot={handleSelectSlot}
        onSlotClick={handleSlotClick}
        onEventClick={handleEventClick}
        onEventUpdate={handleEventUpdate}
        renderEvent={({ occurrence, segment }) => {
          const time = formatDateTimeRange(
            occurrence.start,
            occurrence.end,
            "time",
            { timeZone: FLOATING_TIME_ZONE },
          );
          const minutes = (segment.endMin ?? 0) - (segment.startMin ?? 0);
          if (!occurrence.event.static) {
            const conflict = isConflict(occurrence);
            // The icon sits beside the time where there is no room below it.
            const isTight = conflict && minutes < 45;
            return (
              <div
                className={cn(
                  "min-w-0 font-medium text-xs leading-4",
                  // The outline's amber is too light to read as text.
                  conflict && "text-amber-700 dark:text-amber-400",
                )}
              >
                <span
                  className={
                    isTight ? "@min-[8rem]:hidden" : "@min-[5rem]:hidden"
                  }
                >
                  {formatTime(occurrence.start)}
                </span>
                <span
                  className={cn(
                    "hidden",
                    isTight ? "@min-[8rem]:inline" : "@min-[5rem]:inline",
                  )}
                >
                  {time}
                </span>
                {conflict ? (
                  <TriangleAlertIcon
                    data-slot="conflict-icon"
                    aria-hidden
                    className="pointer-events-none absolute right-1 bottom-1 size-3.5 text-amber-500"
                  />
                ) : null}
              </div>
            );
          }
          return (
            <div
              data-slot="busy-event"
              data-replay-mask=""
              className="w-full min-w-0 text-xs leading-4"
            >
              <div
                className={cn(
                  "font-medium",
                  minutes < 90 ? "truncate" : "wrap-anywhere",
                )}
              >
                {occurrence.event.title || (
                  <Trans i18nKey="weekCalendarBusy" defaults="Busy" />
                )}
              </div>
              {minutes >= 45 ? (
                <div className="@min-[5rem]:block hidden truncate text-muted-foreground">
                  {time}
                </div>
              ) : null}
            </div>
          );
        }}
      >
        <CalendarToolbar
          now={nowFloating}
          earliestOption={earliestOption}
          onNavigate={handleNavigate}
        />
        <EventCalendarContent components={VIEW_COMPONENTS} />
      </EventCalendar>
    </div>
  );
};

export default WeekCalendar;
