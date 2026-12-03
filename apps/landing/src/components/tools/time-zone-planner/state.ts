import { getCity } from "./cities";

export const durations = [30, 45, 60, 90, 120] as const;
export type Duration = (typeof durations)[number];

export const STEP_MINUTES = 15;
export const MAX_PARTICIPANTS = 12;
export const MAX_NAME_LENGTH = 40;

export type Participant = { cityId: string; name?: string };

export type PlannerState = {
  participants: Participant[];
  date: string;
  startMinute: number;
  duration: Duration;
};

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
  const snapped = Math.floor(minute / STEP_MINUTES) * STEP_MINUTES;
  return Math.min(Math.max(snapped, 0), 24 * 60 - duration);
}

function isValidDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseParticipant(value: string): Participant | undefined {
  const dot = value.indexOf(".");
  const cityId = dot === -1 ? value : value.slice(0, dot);
  if (!getCity(cityId)) {
    return undefined;
  }
  const name = dot === -1 ? "" : value.slice(dot + 1).trim();
  return name ? { cityId, name: name.slice(0, MAX_NAME_LENGTH) } : { cityId };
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
  const duration =
    durations.find((d) => d === durationParam) ?? fallback.duration;

  const startParam = params.get("t");
  const start = startParam === null ? Number.NaN : Number(startParam);

  return {
    participants: participants.length ? participants : fallback.participants,
    date: date && isValidDate(date) ? date : fallback.date,
    duration,
    startMinute: Number.isFinite(start)
      ? clampStartMinute(start, duration)
      : clampStartMinute(fallback.startMinute, duration),
  };
}

export function serializeState(state: PlannerState) {
  const params = new URLSearchParams();
  for (const { cityId, name } of state.participants) {
    params.append("p", name ? `${cityId}.${name}` : cityId);
  }
  params.set("d", state.date);
  params.set("t", String(state.startMinute));
  params.set("dur", String(state.duration));
  return `?${params.toString()}`;
}

/**
 * Remove a participant. The first participant anchors the timeline, so
 * removing it re-expresses the selection against the next participant's
 * midnight; `getShiftMinutes` returns old anchor midnight minus new anchor
 * midnight, in minutes.
 */
export function removeCity(
  state: PlannerState,
  index: number,
  getShiftMinutes: (newAnchorCityId: string) => number,
): PlannerState {
  if (state.participants.length <= 1) {
    return state;
  }
  const participants = state.participants.filter((_, i) => i !== index);
  const newAnchor = participants[0];
  if (index !== 0 || !newAnchor) {
    return { ...state, participants };
  }
  return {
    ...state,
    participants,
    startMinute: clampStartMinute(
      state.startMinute + getShiftMinutes(newAnchor.cityId),
      state.duration,
    ),
  };
}
