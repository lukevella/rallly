"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { CalendarIcon, CheckIcon, CopyIcon, PlusIcon } from "lucide-react";
import * as React from "react";
import type { City } from "./cities";
import { findCityForTimeZone, getCity } from "./cities";
import { CityPicker } from "./city-picker";
import { PlannerRow } from "./planner-row";
import type { Duration, PlannerState } from "./state";
import {
  clampStartMinute,
  defaultState,
  durations,
  MAX_PARTICIPANTS,
  parseState,
  removeCity,
  STEP_MINUTES,
  serializeState,
} from "./state";
import {
  formatUtcOffset,
  getOffsetMinutes,
  isWithinWorkingHours,
  zonedMidnight,
} from "./time";

export type TimeZonePlannerLabels = {
  title: string;
  date: string;
  duration: string;
  addCity: string;
  searchCities: string;
  noCities: string;
  removeCity: string;
  personName: string;
  selectTime: string;
  worksForEveryone: string;
  /** Contains "{time}" and "{city}" */
  worksForEveryoneAt: string;
  /** Contains "{names}" */
  outsideHours: string;
  copySummary: string;
  copied: string;
  to: string;
  duration30: string;
  duration45: string;
  duration60: string;
  duration90: string;
  duration120: string;
};

const MINUTE = 60_000;

function nextDay(date: string) {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function anchorZone(state: PlannerState) {
  return getCity(state.participants[0]?.cityId ?? "")?.timeZone ?? "UTC";
}

/** Old anchor midnight minus new anchor midnight, in minutes */
function anchorShift(date: string, fromZone: string, toZone: string) {
  return (
    (zonedMidnight(date, fromZone).getTime() -
      zonedMidnight(date, toZone).getTime()) /
    MINUTE
  );
}

export function TimeZonePlanner({
  locale,
  labels,
}: {
  locale: string;
  labels: TimeZonePlannerLabels;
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
    let next = parseState(window.location.search, defaultState);
    const visitorZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!params.has("d")) {
      next = { ...next, date: todayIn(visitorZone) };
    }
    if (!params.has("p")) {
      const city = findCityForTimeZone(visitorZone);
      if (city && !next.participants.some((p) => p.cityId === city.id)) {
        const shift = anchorShift(next.date, anchorZone(next), city.timeZone);
        next = {
          ...next,
          participants: [{ cityId: city.id }, ...next.participants].slice(
            0,
            MAX_PARTICIPANTS,
          ),
          startMinute: clampStartMinute(
            next.startMinute + shift,
            next.duration,
          ),
        };
      }
    }
    setState(next);
    setReady(true);
  }, []);

  React.useEffect(() => {
    if (ready) {
      window.history.replaceState(null, "", serializeState(state));
    }
  }, [ready, state]);

  const zone = anchorZone(state);
  const dayStart = zonedMidnight(state.date, zone);
  const dayEnd = zonedMidnight(nextDay(state.date), zone);
  const dayLength = (dayEnd.getTime() - dayStart.getTime()) / MINUTE;
  const maxStart = dayLength - state.duration;
  const startMinute = Math.min(state.startMinute, maxStart);
  const slotStart = new Date(dayStart.getTime() + startMinute * MINUTE);
  const slotEnd = new Date(slotStart.getTime() + state.duration * MINUTE);

  const rows = state.participants.flatMap((participant, index) => {
    const city = getCity(participant.cityId);
    return city ? [{ participant, city, index }] : [];
  });

  const setStart = (minute: number) => {
    setState((s) => ({
      ...s,
      startMinute: Math.min(clampStartMinute(minute, s.duration), maxStart),
    }));
  };

  const minuteFromPointer = (clientX: number) => {
    const rect = tracksRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) {
      return startMinute;
    }
    const ratio = (clientX - rect.left) / rect.width;
    return ratio * dayLength - state.duration / 2 + STEP_MINUTES / 2;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 60 : STEP_MINUTES;
    const moves: Record<string, number> = {
      ArrowLeft: startMinute - step,
      ArrowDown: startMinute - step,
      ArrowRight: startMinute + step,
      ArrowUp: startMinute + step,
      Home: 0,
      End: maxStart,
    };
    const target = moves[e.key];
    if (target !== undefined) {
      e.preventDefault();
      setStart(target);
    }
  };

  const time = (timeZone: string) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });

  const anchorCity = rows[0]?.city;
  const outside = rows.filter(
    ({ city }) =>
      !isWithinWorkingHours(city.timeZone, slotStart, state.duration),
  );
  const list = new Intl.ListFormat(locale, { type: "conjunction" });

  const durationLabels: Record<Duration, string> = {
    30: labels.duration30,
    45: labels.duration45,
    60: labels.duration60,
    90: labels.duration90,
    120: labels.duration120,
  };

  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${state.date}T12:00:00Z`));

  const copySummary = async () => {
    const lines = rows.map(({ participant, city }) => {
      const date = new Intl.DateTimeFormat(locale, {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: city.timeZone,
      }).format(slotStart);
      const who = participant.name
        ? `${participant.name} (${city.name})`
        : city.name;
      const offset = formatUtcOffset(
        getOffsetMinutes(city.timeZone, slotStart),
      );
      return `${who}: ${date}, ${time(city.timeZone).format(slotStart)} ${labels.to} ${time(city.timeZone).format(slotEnd)} (${offset})`;
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the times stay visible on the page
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

  const chip =
    "h-8 rounded-full bg-gray-100 px-3 text-gray-700 text-sm ring-0 hover:bg-gray-200";

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-medium text-gray-800 text-lg">{labels.title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={cn(chip, "relative inline-flex items-center gap-1.5")}
          >
            <CalendarIcon className="size-3.5 text-gray-500" />
            <span>{dateLabel}</span>
            <input
              ref={dateInputRef}
              type="date"
              aria-label={labels.date}
              value={state.date}
              required
              onClick={() => dateInputRef.current?.showPicker?.()}
              onChange={(e) => {
                const date = e.target.value;
                if (date) {
                  setState((s) => ({ ...s, date }));
                }
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <Select
            value={String(state.duration)}
            onValueChange={(value) => {
              const duration = durations.find((d) => String(d) === value);
              if (duration) {
                setState((s) => ({
                  ...s,
                  duration,
                  startMinute: clampStartMinute(s.startMinute, duration),
                }));
              }
            }}
          >
            <SelectTrigger aria-label={labels.duration} className={chip}>
              <SelectValue>{durationLabels[state.duration]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {durations.map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {durationLabels[d]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {state.participants.length < MAX_PARTICIPANTS ? (
            <Button
              variant="ghost"
              className={chip}
              onClick={() => setPicking(true)}
            >
              <PlusIcon />
              {labels.addCity}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        ref={tracksRef}
        className={cn(
          "relative touch-pan-y select-none space-y-5",
          dragging ? "cursor-grabbing" : "cursor-pointer",
        )}
        onPointerDown={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest("input, button")) {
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
        {rows.map(({ participant, city, index }) => (
          <PlannerRow
            key={`${city.id}-${index}`}
            city={city}
            name={participant.name}
            locale={locale}
            dayStart={dayStart}
            dayEnd={dayEnd}
            slotStart={slotStart}
            slotEnd={slotEnd}
            durationMinutes={state.duration}
            labels={labels}
            onNameChange={(name) =>
              setState((s) => ({
                ...s,
                participants: s.participants.map((p, i) =>
                  i === index ? { ...p, name: name || undefined } : p,
                ),
              }))
            }
            onRemove={
              rows.length > 1
                ? () =>
                    setState((s) =>
                      removeCity(s, index, (cityId) =>
                        anchorShift(
                          s.date,
                          anchorZone(s),
                          getCity(cityId)?.timeZone ?? "UTC",
                        ),
                      ),
                    )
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
          aria-valuenow={startMinute}
          aria-valuetext={
            anchorCity
              ? `${time(anchorCity.timeZone).format(slotStart)} ${labels.to} ${time(anchorCity.timeZone).format(slotEnd)}`
              : undefined
          }
          onKeyDown={onKeyDown}
          className="relative h-4 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          {Array.from({ length: Math.floor(dayLength / STEP_MINUTES) + 1 }).map(
            (_, i) => {
              const minute = i * STEP_MINUTES;
              const inside =
                minute >= startMinute && minute <= startMinute + state.duration;
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: ticks are positional
                  key={i}
                  aria-hidden="true"
                  className={cn(
                    "absolute top-0 w-px",
                    minute % 60 === 0 ? "h-2.5" : "h-1.5",
                    inside ? "bg-primary" : "bg-gray-300",
                  )}
                  style={{ left: `${(minute / dayLength) * 100}%` }}
                />
              );
            },
          )}
        </div>
      </div>

      {picking ? (
        <div className="mt-4 max-w-xs">
          <CityPicker
            labels={labels}
            onSelect={addCity}
            onDismiss={() => setPicking(false)}
          />
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p
          className="flex items-center gap-2 text-gray-700 text-sm"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              outside.length ? "bg-amber-400" : "bg-primary",
            )}
          />
          {outside.length === 0 && anchorCity ? (
            <span>
              {labels.worksForEveryone}
              <span aria-hidden="true"> · </span>
              {labels.worksForEveryoneAt
                .replace("{time}", time(anchorCity.timeZone).format(slotStart))
                .replace("{city}", anchorCity.name)}
            </span>
          ) : (
            <span>
              {labels.outsideHours.replace(
                "{names}",
                list.format(
                  outside.map(
                    ({ participant, city }) => participant.name || city.name,
                  ),
                ),
              )}
            </span>
          )}
        </p>
        <Button size="sm" onClick={copySummary}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? labels.copied : labels.copySummary}
        </Button>
      </div>
    </div>
  );
}
