import { getCity } from "./cities";
import { getLocalParts, zonedWallTime } from "./time";

export const durations = [30, 45, 60, 90, 120] as const;
export const MIN_DURATION = 5;
export const MAX_DURATION = 12 * 60;

export function isValidDuration(minutes: number) {
  return (
    Number.isInteger(minutes) &&
    minutes >= MIN_DURATION &&
    minutes <= MAX_DURATION &&
    minutes % 5 === 0
  );
}

export type DurationUnit = "minutes" | "hours";

/** Hours when the duration is a whole or quarter hour, minutes otherwise */
export function splitDuration(minutes: number) {
  return minutes >= 60 && minutes % 15 === 0
    ? { amount: minutes / 60, unit: "hours" as const }
    : { amount: minutes, unit: "minutes" as const };
}

/** A typed amount with either decimal separator, or null */
export function parseAmount(text: string) {
  const normalized = text.trim().replace(",", ".");
  return /^\d*\.?\d+$/.test(normalized) ? Number(normalized) : null;
}

export function toDurationMinutes(amount: number, unit: DurationUnit) {
  const minutes = unit === "hours" ? Math.round(amount * 60) : amount;
  return isValidDuration(minutes) ? minutes : null;
}

export const STEP_MINUTES = 15;
export const MAX_PARTICIPANTS = 12;

export type Participant = { cityId: string };

export type PlannerState = {
  participants: Participant[];
  date: string;
  startMinute: number;
  duration: number;
  /** Unset follows the viewer's locale */
  timeFormat?: TimeFormat;
};

export type TimeFormat = "12h" | "24h";

function isTimeFormat(value: string | null): value is TimeFormat {
  return value === "12h" || value === "24h";
}

export const defaultState: PlannerState = {
  participants: [
    { cityId: "london" },
    { cityId: "new-york" },
    { cityId: "berlin" },
  ],
  date: "2026-12-02",
  startMinute: 14 * 60,
  duration: 60,
};

export function clampStartMinute(minute: number, duration: number) {
  const snap = (value: number) =>
    Math.floor(value / STEP_MINUTES) * STEP_MINUTES;
  // The cap snaps too, so a capped start stays on the grid
  return Math.min(Math.max(snap(minute), 0), snap(24 * 60 - duration));
}

export function isValidDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  if (year < 1970 || year > 2100) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseParticipant(value: string): Participant | undefined {
  // Older links carried a name after a dot; keep only the city
  const cityId = value.split(".")[0] ?? "";
  return getCity(cityId) ? { cityId } : undefined;
}

export function parseState(
  search: string,
  fallback: PlannerState,
): PlannerState {
  const params = new URLSearchParams(search);

  const participants = params
    .getAll("p")
    .map(parseParticipant)
    .filter((p): p is Participant => p !== undefined)
    .slice(0, MAX_PARTICIPANTS);

  const date = params.get("d");

  const durationParam = Number(params.get("dur"));
  const duration = isValidDuration(durationParam)
    ? durationParam
    : fallback.duration;

  const format = params.get("f");

  const startParam = params.get("t");
  const start = startParam === null ? Number.NaN : Number(startParam);

  return {
    participants: participants.length ? participants : fallback.participants,
    date: date && isValidDate(date) ? date : fallback.date,
    duration,
    startMinute: Number.isFinite(start)
      ? clampStartMinute(start, duration)
      : clampStartMinute(fallback.startMinute, duration),
    ...(isTimeFormat(format) ? { timeFormat: format } : {}),
  };
}

/** Every query param the planner owns, so a URL write can replace them all */
export const STATE_PARAMS = ["p", "d", "t", "dur", "f"] as const;

export function serializeState(state: PlannerState) {
  const params = new URLSearchParams();
  for (const { cityId } of state.participants) {
    params.append("p", cityId);
  }
  params.set("d", state.date);
  params.set("t", String(state.startMinute));
  params.set("dur", String(state.duration));
  if (state.timeFormat) {
    params.set("f", state.timeFormat);
  }
  return `?${params.toString()}`;
}

export function addDays(date: string, days: number) {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function anchorTimeZone(state: PlannerState) {
  return getCity(state.participants[0]?.cityId ?? "")?.timeZone ?? "UTC";
}

/**
 * The selection's date and start minute on another city's clock, at the
 * same instant. The date moves with it when that city is already on the
 * next day or still on the previous one.
 */
export function reanchor(state: PlannerState, timeZone: string) {
  const instant = zonedWallTime(
    state.date,
    state.startMinute,
    anchorTimeZone(state),
  );
  const { minutes, dayDelta } = getLocalParts(timeZone, instant, state.date);
  return {
    date: addDays(state.date, dayDelta),
    startMinute: clampStartMinute(minutes, state.duration),
  };
}

/**
 * Remove a participant. The first participant anchors the timeline, so
 * removing it re-expresses the selection on the next participant's clock.
 */
export function removeCity(state: PlannerState, index: number): PlannerState {
  if (state.participants.length <= 1) {
    return state;
  }
  const participants = state.participants.filter((_, i) => i !== index);
  const newAnchor = participants[0];
  if (index !== 0 || !newAnchor) {
    return { ...state, participants };
  }
  const timeZone = getCity(newAnchor.cityId)?.timeZone ?? "UTC";
  return { ...state, participants, ...reanchor(state, timeZone) };
}
