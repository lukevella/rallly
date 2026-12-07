"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Card, CardContent, CardFooter } from "@rallly/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import {
  CheckIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  DownloadIcon,
  PlusIcon,
} from "lucide-react";
import * as React from "react";
import {
  createGoogleCalendarUrl,
  createIcsFile,
  formatMeetingText,
} from "./calendar";
import type { City } from "./cities";
import { findCityForTimeZone, getCity } from "./cities";
import { CityPicker } from "./city-picker";
import type { DurationLabels } from "./duration-picker";
import { DurationPicker } from "./duration-picker";
import GoogleCalendarIcon from "./google-calendar.svg";
import { PendingText } from "./pending-text";
import { PlannerRow } from "./planner-row";
import type { PlannerState } from "./state";
import {
  addDays,
  anchorTimeZone,
  clampStartMinute,
  defaultState,
  isValidDate,
  MAX_PARTICIPANTS,
  parseState,
  reanchor,
  removeCity,
  STATE_PARAMS,
  STEP_MINUTES,
  serializeState,
} from "./state";
import {
  getLocalParts,
  isWithinWorkingHours,
  prefers12Hour,
  zonedMidnight,
  zonedWallTime,
} from "./time";
import type { TimeFormatLabels } from "./time-format-switcher";
import { TimeFormatSwitcher } from "./time-format-switcher";

export type TimeZonePlannerLabels = DurationLabels &
  TimeFormatLabels & {
    title: string;
    date: string;
    addCity: string;
    searchCities: string;
    noCities: string;
    removeCity: string;
    selectTime: string;
    worksForEveryone: string;
    /** Contains "{time}" and "{city}" */
    worksForEveryoneAt: string;
    /** Contains "{names}" */
    outsideHours: string;
    copySummary: string;
    meetingTime: string;
    durationLine: string;
    addToGoogleCalendar: string;
    downloadIcs: string;
    eventTitle: string;
    copied: string;
    to: string;
  };

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
const URL_WRITE_DELAY = 300;

function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Minutes after the anchor date's midnight on `timeZone`'s wall clock */
function wallMinute(timeZone: string, instant: Date, date: string) {
  const { minutes, dayDelta } = getLocalParts(timeZone, instant, date);
  return minutes + dayDelta * DAY_MINUTES;
}

function dateFormat(locale: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** Every weekday and month pairing, stacked to size the date button to the widest */
function widestDateLabels(locale: string) {
  const format = dateFormat(locale);
  const labels = new Set<string>();
  for (let month = 0; month < 12; month++) {
    // The 22nd to the 28th covers every weekday with a two digit day
    for (let day = 22; day <= 28; day++) {
      labels.add(format.format(new Date(Date.UTC(2026, month, day, 12))));
    }
  }
  return [...labels];
}

function slotStartOf(state: PlannerState) {
  return zonedWallTime(state.date, state.startMinute, anchorTimeZone(state));
}

export function TimeZonePlanner({
  locale,
  labels,
  className,
  children,
}: {
  locale: string;
  labels: TimeZonePlannerLabels;
  className?: string;
  /** Caption under the card, beside the time format */
  children?: React.ReactNode;
}) {
  const [state, setState] = React.useState<PlannerState>(defaultState);
  const [ready, setReady] = React.useState(false);
  const [picking, setPicking] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const tracksRef = React.useRef<HTMLDivElement>(null);
  const dateInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // A missing or invalid date both mean today, on the visitor's calendar
    let next = parseState(window.location.search, {
      ...defaultState,
      date: todayIn(zone),
    });
    if (!params.has("p")) {
      // Swap the first default city for the visitor's own, so the row count
      // and page height stay as rendered
      const city = findCityForTimeZone(zone);
      if (city && !next.participants.some((p) => p.cityId === city.id)) {
        next = {
          ...next,
          participants: [{ cityId: city.id }, ...next.participants.slice(1)],
          // A shared time keeps its instant; the default time is a wall
          // time, so the visitor gets it on their own clock
          ...(params.has("t") ? reanchor(next, city.timeZone) : {}),
        };
      }
    }
    setState(next);
    setReady(true);
  }, []);

  // Debounced: browsers rate limit replaceState, and Next dispatches a router
  // update on each call, so writing on every drag step can throw
  React.useEffect(() => {
    if (!ready) {
      return;
    }
    const timeout = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const own = new URLSearchParams(serializeState(state));
      for (const key of STATE_PARAMS) {
        url.searchParams.delete(key);
      }
      for (const [key, value] of own) {
        url.searchParams.append(key, value);
      }
      try {
        window.history.replaceState(window.history.state, "", url);
      } catch {
        // The link stays stale; the planner itself keeps working
      }
    }, URL_WRITE_DELAY);
    return () => window.clearTimeout(timeout);
  }, [ready, state]);

  const zone = anchorTimeZone(state);
  const dayStart = zonedMidnight(state.date, zone);
  const dayEnd = zonedMidnight(addDays(state.date, 1), zone);
  const dayLength = (dayEnd.getTime() - dayStart.getTime()) / MINUTE;
  const maxStart = clampStartMinute(DAY_MINUTES, state.duration);
  const slotStart = slotStartOf(state);
  const slotEnd = new Date(slotStart.getTime() + state.duration * MINUTE);

  const rows = state.participants.flatMap((participant, index) => {
    const city = getCity(participant.cityId);
    return city ? [{ city, index }] : [];
  });

  const setStart = (minute: number) => {
    setState((s) => {
      const startMinute = clampStartMinute(minute, s.duration);
      return startMinute === s.startMinute ? s : { ...s, startMinute };
    });
  };

  const minuteFromPointer = (clientX: number) => {
    const rect = tracksRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) {
      return state.startMinute;
    }
    const elapsed =
      ((clientX - rect.left) / rect.width) * dayLength -
      state.duration / 2 +
      STEP_MINUTES / 2;
    const clamped = Math.min(Math.max(elapsed, 0), dayLength);
    return wallMinute(
      zone,
      new Date(dayStart.getTime() + clamped * MINUTE),
      state.date,
    );
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 60 : STEP_MINUTES;
    // Steps move by elapsed time, so the slot skips a spring forward gap
    // instead of landing on wall times that don't exist. A repeated autumn
    // hour can't be held as a wall time, so a step that would read back
    // earlier falls back to stepping the wall clock.
    const by = (minutes: number) => {
      const target = wallMinute(
        zone,
        new Date(slotStart.getTime() + minutes * MINUTE),
        state.date,
      );
      return Math.sign(target - state.startMinute) === Math.sign(minutes)
        ? target
        : state.startMinute + minutes;
    };
    const moves: Record<string, number> = {
      ArrowLeft: by(-step),
      ArrowDown: by(-step),
      ArrowRight: by(step),
      ArrowUp: by(step),
      PageDown: by(-60),
      PageUp: by(60),
      Home: 0,
      End: maxStart,
    };
    const target = moves[e.key];
    if (target !== undefined) {
      e.preventDefault();
      setStart(target);
    }
  };

  const hour12 = state.timeFormat
    ? state.timeFormat === "12h"
    : prefers12Hour(locale);

  const time = (timeZone: string) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: hour12 ? "h12" : "h23",
      timeZone,
    });

  const anchorCity = rows[0]?.city;
  const outside = rows.filter(
    ({ city }) =>
      !isWithinWorkingHours(city.timeZone, slotStart, state.duration),
  );
  const worksForEveryone = outside.length === 0;
  const list = new Intl.ListFormat(locale, { type: "conjunction" });

  const dateLabel = dateFormat(locale).format(
    new Date(`${state.date}T12:00:00Z`),
  );
  const dateSizers = React.useMemo(() => widestDateLabels(locale), [locale]);

  const meetingText = () =>
    formatMeetingText({
      locale,
      cities: rows.map(({ city }) => city),
      start: slotStart,
      end: slotEnd,
      durationMinutes: state.duration,
      hour12,
      labels: {
        meetingTime: labels.meetingTime,
        duration: labels.durationLine,
      },
    });

  const shareUrl = () => {
    const url = new URL(window.location.href);
    url.search = serializeState(state);
    url.hash = "";
    return url.toString();
  };

  const calendarEvent = () => ({
    title: labels.eventTitle,
    description: meetingText(),
    url: shareUrl(),
    start: slotStart,
    end: slotEnd,
  });

  const openGoogleCalendar = () => {
    window.open(
      createGoogleCalendarUrl(calendarEvent()),
      "_blank",
      "noopener,noreferrer",
    );
  };

  const downloadIcs = () => {
    const file = createIcsFile({
      ...calendarEvent(),
      uid: crypto.randomUUID(),
      now: new Date(),
    });
    const href = URL.createObjectURL(
      new Blob([file], { type: "text/calendar;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = href;
    link.download = `meeting-${state.date}.ics`;
    link.click();
    URL.revokeObjectURL(href);
  };

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(meetingText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the page itself still shows everything
    }
  };

  const addCity = (city: City) => {
    setState((s) => ({
      ...s,
      participants: [...s.participants, { cityId: city.id }].slice(
        0,
        MAX_PARTICIPANTS,
      ),
    }));
    setPicking(false);
  };

  // The shared select trigger's shape on native controls, white like the
  // default button
  const control =
    "h-9 rounded-control bg-white px-2.5 text-foreground text-sm ring-1 ring-button-outline ring-inset transition-[background-color,box-shadow] hover:bg-gray-50";

  return (
    <>
      <Card
        className={cn(
          "rounded-none border-x-0 sm:rounded-2xl sm:border-x",
          className,
        )}
      >
        <CardContent className="p-4 sm:p-8">
          <div className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-3 lg:flex-nowrap lg:items-start">
            <h2 className="wrap-break-word min-w-0 flex-1 hyphens-auto font-medium text-gray-800 text-lg lg:flex-none lg:leading-9">
              {labels.title}
            </h2>
            <div className="order-last flex basis-full flex-wrap items-center gap-2 lg:order-none lg:flex-1 lg:justify-end">
              <label
                className={cn(
                  control,
                  "relative inline-flex items-center gap-1.5 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                )}
              >
                <span className="grid tabular-nums">
                  {dateSizers.map((label) => (
                    <span
                      key={label}
                      className="invisible col-start-1 row-start-1"
                    >
                      {label}
                    </span>
                  ))}
                  <PendingText
                    ready={ready}
                    className="col-start-1 row-start-1"
                  >
                    {dateLabel}
                  </PendingText>
                </span>
                <ChevronsUpDownIcon
                  data-icon="inline-end"
                  className="size-4 opacity-50"
                />
                <input
                  ref={dateInputRef}
                  type="date"
                  aria-label={labels.date}
                  value={state.date}
                  min="1970-01-01"
                  max="2100-12-31"
                  required
                  onClick={() => dateInputRef.current?.showPicker?.()}
                  onChange={(e) => {
                    const date = e.target.value;
                    if (isValidDate(date)) {
                      setState((s) => ({ ...s, date }));
                    }
                  }}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
              <DurationPicker
                value={state.duration}
                labels={labels}
                className={control}
                onChange={(duration) =>
                  setState((s) =>
                    s.duration === duration
                      ? s
                      : {
                          ...s,
                          duration,
                          startMinute: clampStartMinute(
                            s.startMinute,
                            duration,
                          ),
                        },
                  )
                }
              />
            </div>
            {state.participants.length < MAX_PARTICIPANTS ? (
              <Popover open={picking} onOpenChange={setPicking}>
                <PopoverTrigger render={<Button />}>
                  <PlusIcon data-icon="inline-start" />
                  {labels.addCity}
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  positionMethod="fixed"
                  className="w-72 gap-0 overflow-hidden p-0"
                >
                  <CityPicker labels={labels} onSelect={addCity} />
                </PopoverContent>
              </Popover>
            ) : null}
          </div>

          <div
            ref={tracksRef}
            className="relative touch-pan-y select-none space-y-5"
            onPointerDown={(e) => {
              const target = e.target as HTMLElement;
              // Only the hour strips and the scrubber start a drag
              if (!target.closest("[data-track], [role=slider]")) {
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              setStart(minuteFromPointer(e.clientX));
            }}
            onPointerMove={(e) => {
              if (dragging) {
                setStart(minuteFromPointer(e.clientX));
              }
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
          >
            {rows.map(({ city, index }) => (
              <PlannerRow
                key={`${city.id}-${index}`}
                city={city}
                locale={locale}
                dayStart={dayStart}
                dayEnd={dayEnd}
                slotStart={slotStart}
                slotEnd={slotEnd}
                durationMinutes={state.duration}
                hour12={hour12}
                highlight={worksForEveryone ? "success" : "default"}
                dragging={dragging}
                ready={ready}
                labels={labels}
                onRemove={
                  rows.length > 1
                    ? () => setState((s) => removeCity(s, index))
                    : undefined
                }
              />
            ))}

            <div
              role="slider"
              tabIndex={0}
              aria-label={labels.selectTime}
              aria-valuemin={0}
              aria-valuemax={maxStart}
              aria-valuenow={state.startMinute}
              aria-valuetext={
                anchorCity
                  ? `${time(anchorCity.timeZone).format(slotStart)} ${labels.to} ${time(anchorCity.timeZone).format(slotEnd)}`
                  : undefined
              }
              onKeyDown={onKeyDown}
              className={cn(
                "relative h-4 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                dragging ? "cursor-grabbing" : "cursor-pointer",
              )}
            >
              {Array.from({
                length: Math.floor(dayLength / STEP_MINUTES) + 1,
              }).map((_, i) => {
                const minute = i * STEP_MINUTES;
                const selectedFrom =
                  (slotStart.getTime() - dayStart.getTime()) / MINUTE;
                const inside =
                  minute >= selectedFrom &&
                  minute <= selectedFrom + state.duration;
                return (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: ticks are positional
                    key={i}
                    aria-hidden="true"
                    className={cn(
                      "absolute top-0 w-px",
                      minute % 60 === 0 ? "h-2.5" : "h-1.5",
                      inside
                        ? worksForEveryone
                          ? "bg-green-600"
                          : "bg-primary"
                        : "bg-gray-300",
                    )}
                    style={{ left: `${(minute / dayLength) * 100}%` }}
                  />
                );
              })}
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-3 border-t bg-gray-50 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-8 sm:py-4">
          <p
            className="flex items-center gap-2 text-gray-700 text-sm"
            aria-live="polite"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full",
                worksForEveryone ? "bg-green-600" : "bg-amber-400",
                !ready && "invisible",
              )}
            />
            <PendingText ready={ready}>
              {worksForEveryone && anchorCity ? (
                <span>
                  {labels.worksForEveryone}
                  <span aria-hidden="true"> · </span>
                  {labels.worksForEveryoneAt
                    .replace(
                      "{time}",
                      time(anchorCity.timeZone).format(slotStart),
                    )
                    .replace("{city}", anchorCity.name)}
                </span>
              ) : (
                <span>
                  {labels.outsideHours.replace(
                    "{names}",
                    list.format(outside.map(({ city }) => city.name)),
                  )}
                </span>
              )}
            </PendingText>
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Button onClick={copySummary}>
              {copied ? (
                <CheckIcon data-icon="inline-start" />
              ) : (
                <CopyIcon data-icon="inline-start" />
              )}
              {copied ? labels.copied : labels.copySummary}
            </Button>
            <Button onClick={openGoogleCalendar}>
              <GoogleCalendarIcon data-icon="inline-start" className="size-4" />
              {labels.addToGoogleCalendar}
            </Button>
            <Button onClick={downloadIcs}>
              <DownloadIcon data-icon="inline-start" />
              {labels.downloadIcs}
            </Button>
          </div>
        </CardFooter>
      </Card>
      <div className="mt-4 flex items-center justify-between gap-4">
        <div>{children}</div>
        <TimeFormatSwitcher
          value={ready ? (hour12 ? "12h" : "24h") : null}
          labels={labels}
          onChange={(timeFormat) => setState((s) => ({ ...s, timeFormat }))}
        />
      </div>
    </>
  );
}
