import type { DateTimeOption } from "@/features/poll/components/forms/poll-options-form/types";
import type { VoteType } from "@/features/poll/constants";
import type { ResultsVisibility } from "@/features/poll/schema";
import type { PollComment } from "@/features/poll/types";
import {
  addMinutesToWallTime,
  instantToWallTime,
  wallTimeDiffInMinutes,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import { encodeDateOption } from "@/lib/utils/date-time-utils";

/** Trimmed and lowercased, so addresses compare regardless of how they were typed. */
export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function filterParticipantsByVote<
  T extends { votes: { optionId: string; type: VoteType }[] },
>(participants: T[], optionId: string, voteType: VoteType): T[] {
  return participants.filter((participant) => {
    return participant.votes.some((vote) => {
      return vote.optionId === optionId && vote.type === voteType;
    });
  });
}

/**
 * With hidden participants, a viewer who is not the host sees only their
 * own comments; the author names would otherwise reveal who responded.
 */
export function filterCommentsForViewer({
  comments,
  viewerUserId,
  hideParticipants,
}: {
  comments: PollComment[];
  viewerUserId: string | null;
  hideParticipants: boolean;
}): PollComment[] {
  if (!hideParticipants) {
    return comments;
  }
  if (!viewerUserId) {
    return [];
  }
  return comments.filter((comment) => comment.userId === viewerUserId);
}

/**
 * When participants see each option's votes, from the stored pair of
 * columns. Code from before `resultsVisibility` writes only `hideScores`, so
 * that decides between the two values it knows. It can't tell that a poll is
 * on "never", so its writes don't end that: only new code does.
 */
export function getResultsVisibility({
  hideScores,
  resultsVisibility,
}: {
  hideScores: boolean;
  resultsVisibility: ResultsVisibility;
}): ResultsVisibility {
  if (resultsVisibility === "never") {
    return "never";
  }
  return hideScores ? "afterResponse" : "always";
}

/**
 * The visibility a write asks for, or undefined when it leaves the setting
 * alone. The boolean cannot express "never", so whoever sends it hasn't seen
 * that setting, and a poll already on it stays there.
 */
export function resolveResultsVisibilityInput({
  resultsVisibility,
  hideScores,
  current = "always",
}: {
  resultsVisibility?: ResultsVisibility;
  hideScores?: boolean;
  current?: ResultsVisibility;
}): ResultsVisibility | undefined {
  if (resultsVisibility !== undefined || hideScores === undefined) {
    return resultsVisibility;
  }
  if (current === "never") {
    return "never";
  }
  return hideScores ? "afterResponse" : "always";
}

/** Both columns, so code that reads only `hideScores` still hides results. */
export function toResultsVisibilityColumns(
  resultsVisibility: ResultsVisibility,
) {
  return { resultsVisibility, hideScores: resultsVisibility !== "always" };
}

/**
 * Whether names are hidden, as it takes effect: "never" always hides them.
 * Applied to reads as well as writes, because code from before "never"
 * existed can still store the setting as false.
 */
export function resolveHideParticipants<T extends boolean | undefined>({
  resultsVisibility,
  hideParticipants,
}: {
  resultsVisibility: ResultsVisibility;
  hideParticipants: T;
}): T | true {
  return resultsVisibility === "never" ? true : hideParticipants;
}

/**
 * The privacy settings to save. Comments name their authors, so they are off
 * when names are hidden. Only for writes: polls saved before this rule keep
 * the comments they have.
 */
export function resolvePrivacySettings<T extends boolean | undefined>({
  resultsVisibility,
  hideParticipants: requested,
  disableComments,
}: {
  resultsVisibility: ResultsVisibility;
  hideParticipants: T;
  disableComments: T;
}): { hideParticipants: T | true; disableComments: T | true } {
  const hideParticipants = resolveHideParticipants({
    resultsVisibility,
    hideParticipants: requested,
  });
  return {
    hideParticipants,
    disableComments: hideParticipants ? true : disableComments,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export type AvailabilitySpan = {
  start: string;
  end: string;
  allDay: boolean;
  modifiers: string[];
};

/**
 * A participant's votes as availability: one span per option they can
 * make, in option order. A "no" is absence, as in a free/busy listing, and
 * "ifNeedBe" is a modifier on an available span. All-day options are stored
 * as UTC midnight with a zero duration, so they span their UTC day.
 */
export function toAvailabilitySpans({
  kind,
  votes,
}: {
  kind: "date" | "time";
  votes: {
    type: VoteType;
    option: { startTime: Date; duration: number };
  }[];
}): AvailabilitySpan[] {
  const allDay = kind === "date";
  return votes
    .filter((vote) => vote.type !== "no")
    .sort((a, b) => a.option.startTime.getTime() - b.option.startTime.getTime())
    .map(({ type, option }) => ({
      start: option.startTime.toISOString(),
      end: new Date(
        option.startTime.getTime() +
          (allDay ? DAY_MS : option.duration * MINUTE_MS),
      ).toISOString(),
      allDay,
      modifiers: type === "ifNeedBe" ? ["ifNeedBe"] : [],
    }));
}

export type OptionVotes = {
  yes: string[];
  ifNeedBe: string[];
  no: string[];
};

/**
 * Options in the order a host picks from: most available first, with a
 * firm yes outranking an ifNeedBe at the same total. Ties keep option order.
 */
export function rankOptionsByPopularity<T extends { id: string }>({
  options,
  participants,
}: {
  options: T[];
  participants: { id: string; votes: { optionId: string; type: VoteType }[] }[];
}): (T & { votes: OptionVotes })[] {
  const votesByOptionId = new Map<string, OptionVotes>(
    options.map((option) => [option.id, { yes: [], ifNeedBe: [], no: [] }]),
  );
  for (const participant of participants) {
    for (const vote of participant.votes) {
      votesByOptionId.get(vote.optionId)?.[vote.type].push(participant.id);
    }
  }
  return options
    .map((option) => ({
      ...option,
      votes: votesByOptionId.get(option.id) ?? {
        yes: [],
        ifNeedBe: [],
        no: [],
      },
    }))
    .sort((a, b) => comparePopularity(a.votes, b.votes));
}

/**
 * The best dates: the most people available, and of those the most yes votes,
 * since if need be is a weaker answer. None while no one is available.
 */
export function bestOptionIds(
  options: { id: string; votes: OptionVotes }[],
): Set<string> {
  const available = (votes: OptionVotes) =>
    votes.yes.length + votes.ifNeedBe.length;
  const top = options.reduce<OptionVotes | undefined>(
    (best, { votes }) =>
      !best || comparePopularity(votes, best) < 0 ? votes : best,
    undefined,
  );
  if (!top || available(top) === 0) {
    return new Set();
  }
  return new Set(
    options
      .filter(
        ({ votes }) =>
          available(votes) === available(top) &&
          votes.yes.length === top.yes.length,
      )
      .map(({ id }) => id),
  );
}

function comparePopularity(a: OptionVotes, b: OptionVotes) {
  const score = (votes: OptionVotes) => [
    votes.yes.length + votes.ifNeedBe.length,
    votes.yes.length,
    votes.ifNeedBe.length,
  ];
  const sa = score(a);
  const sb = score(b);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return sb[i] - sa[i];
  }
  return 0;
}

/**
 * Where the chosen option stood in the finalize list. Tied options share a
 * rank, so picking one of several joint winners reads as rank 1, tied.
 */
export function getChosenOptionRank({
  options,
  participants,
  optionId,
}: {
  options: { id: string }[];
  participants: { id: string; votes: { optionId: string; type: VoteType }[] }[];
  optionId: string;
}) {
  const ranked = rankOptionsByPopularity({ options, participants });
  const chosen = ranked.find((option) => option.id === optionId);
  if (!chosen) {
    return {
      chosen_rank: null,
      chosen_tied: false,
      option_count: ranked.length,
    };
  }
  let better = 0;
  let tied = 0;
  for (const option of ranked) {
    if (option.id === optionId) continue;
    const order = comparePopularity(option.votes, chosen.votes);
    if (order < 0) better++;
    if (order === 0) tied++;
  }
  return {
    chosen_rank: better + 1,
    chosen_tied: tied > 0,
    option_count: ranked.length,
  };
}

const HOUR_MS = 3_600_000;
// Floating times are stored as wall clock in UTC; the viewer's zone can be
// up to 14 hours either side.
const FLOATING_SLACK_MS = 14 * HOUR_MS;

/**
 * How far ahead of finalize the event starts. A floating time (all day, or a
 * poll without a zone) only counts as past once it is past in every zone.
 */
export function getFinalizeTiming({
  start,
  end,
  allDay,
  timeZone,
  now,
}: {
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  now: Date;
}) {
  const floating = allDay || !timeZone;
  const pastAfter = allDay
    ? end.getTime() + FLOATING_SLACK_MS
    : start.getTime() + (floating ? FLOATING_SLACK_MS : 0);
  return {
    hours_to_start: Math.round((start.getTime() - now.getTime()) / HOUR_MS),
    is_past: now.getTime() > pastAfter,
    floating_time: floating,
  };
}

const notifyBuckets = {
  yes: "yes",
  ifNeedBe: "if_need_be",
  no: "no",
} as const;

type NotifyBucket =
  | (typeof notifyBuckets)[keyof typeof notifyBuckets]
  | "no_response";

export type NotifySelectionSummary = Record<
  `notify_eligible_${NotifyBucket}` | `notify_selected_${NotifyBucket}`,
  number
> & { notify_selection_changed: boolean };

/**
 * Who a host could have notified at finalize and who they selected, by vote
 * on the chosen option, so the default selection can be judged from data.
 * Only participants with an email can be notified. This measures the host's
 * choice per participant, not delivery: participants sharing an address get
 * one email, but each is counted under their own vote.
 */
export function summarizeNotifySelection({
  participants,
  optionId,
  notifyParticipantIds,
}: {
  participants: {
    id: string;
    email: string | null;
    votes: { optionId: string; type: VoteType }[];
  }[];
  optionId: string;
  notifyParticipantIds: string[];
}): NotifySelectionSummary {
  const notifyIds = new Set(notifyParticipantIds);
  const summary: NotifySelectionSummary = {
    notify_eligible_yes: 0,
    notify_eligible_if_need_be: 0,
    notify_eligible_no: 0,
    notify_eligible_no_response: 0,
    notify_selected_yes: 0,
    notify_selected_if_need_be: 0,
    notify_selected_no: 0,
    notify_selected_no_response: 0,
    notify_selection_changed: false,
  };
  let eligible = 0;
  let selected = 0;
  for (const participant of participants) {
    if (!participant.email) continue;
    const vote = participant.votes.find((v) => v.optionId === optionId)?.type;
    const bucket: NotifyBucket = vote ? notifyBuckets[vote] : "no_response";
    summary[`notify_eligible_${bucket}`]++;
    eligible++;
    if (notifyIds.has(participant.id)) {
      summary[`notify_selected_${bucket}`]++;
      selected++;
    }
  }
  // The dialog starts with everyone who has an email selected.
  summary.notify_selection_changed = selected !== eligible;
  return summary;
}

/**
 * Properties that join a client event to its poll. `poll_id` is a plain
 * property as well as the group because PostHog drops group associations
 * on personless events.
 */
export function pollEventProperties({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId?: string | null;
}) {
  return {
    poll_id: pollId,
    $groups: { poll: pollId, ...(spaceId ? { space: spaceId } : {}) },
  };
}

export function resolvePollViewTimeZone({
  floating,
  displayTimeZone,
  viewerTimeZone,
}: {
  floating: boolean;
  displayTimeZone: string | null;
  viewerTimeZone: string;
}) {
  if (floating) {
    return { timeZone: "UTC", pinned: false, floating: true };
  }
  if (displayTimeZone) {
    return { timeZone: displayTimeZone, pinned: true, floating: false };
  }
  return { timeZone: viewerTimeZone, pinned: false, floating: false };
}

/**
 * The zone a poll's finalized event carries: null if the poll is floating,
 * else the pinned zone, else the zone its times were entered in, else the
 * poll owner's zone (not the member who finalizes), else UTC, so calendar
 * invites name a real zone.
 */
export function getEventTimeZone({
  floating,
  displayTimeZone,
  timeZone,
  ownerTimeZone,
}: {
  floating: boolean;
  displayTimeZone: string | null;
  timeZone: string | null;
  ownerTimeZone: string | null;
}) {
  if (floating) {
    return null;
  }
  return displayTimeZone ?? (timeZone || null) ?? ownerTimeZone ?? "UTC";
}

/**
 * The zones and options a new poll is stored with. Timed options are instants
 * converted from the entry zone, so a time poll needs one; null when it has
 * none. Date-only options stay at UTC midnight so they never shift.
 */
export function toCreatedPollTimes({
  options,
  timeZone,
  displayTimeZone,
}: {
  options: { startDate: string; endDate?: string }[];
  timeZone: string | null | undefined;
  displayTimeZone: string | null | undefined;
}) {
  const isTimePoll = options.some((option) => option.endDate);
  if (isTimePoll && !timeZone) {
    return null;
  }
  const entryTimeZone = isTimePoll ? (timeZone ?? null) : null;

  return {
    kind: isTimePoll ? ("time" as const) : ("date" as const),
    timeZone: entryTimeZone,
    displayTimeZone: isTimePoll ? (displayTimeZone ?? null) : null,
    options: options.map((option) => ({
      startTime: wallTimeToInstant(
        option.startDate,
        entryTimeZone && option.endDate ? entryTimeZone : "UTC",
      ),
      duration: option.endDate
        ? wallTimeDiffInMinutes(option.startDate, option.endDate)
        : 0,
    })),
  };
}

/**
 * The zone timed options of an edit are written in: the submitted entry
 * zone, or the stored one when the edit omits it. A floating poll has none,
 * so its wall times stay labelled UTC.
 */
export function resolveEditEntryTimeZone({
  priorTimeZone,
  inputTimeZone,
}: {
  priorTimeZone: string | null;
  inputTimeZone: string | null | undefined;
}) {
  return inputTimeZone === undefined ? priorTimeZone : inputTimeZone;
}

/**
 * The zones an edited poll is stored with, or null when a poll that isn't
 * floating would be left a time poll with no zone. Only a legacy floating
 * poll may stay without one; giving it a zone reinterprets its wall times in
 * that zone and ends floating. `endsFloating` flags that edit, which is only
 * allowed before votes exist: a vote cast on a floating wall time would move
 * to another instant. `activity` is the pair "Time zone changed" compares:
 * the display zone, or for a floating poll the entry zone.
 */
export function resolveEditedPollZones({
  kind,
  prior,
  input,
}: {
  kind: "time" | "date";
  prior: {
    timeZone: string | null;
    displayTimeZone: string | null;
    floating: boolean;
  };
  input: {
    timeZone: string | null | undefined;
    displayTimeZone: string | null | undefined;
  };
}) {
  const timeZone =
    kind === "time"
      ? resolveEditEntryTimeZone({
          priorTimeZone: prior.timeZone,
          inputTimeZone: input.timeZone,
        })
      : null;

  if (kind === "time" && !timeZone && !prior.floating) {
    return null;
  }
  const floating = kind === "time" && !timeZone;

  const displayTimeZone =
    kind === "time" && !floating
      ? input.displayTimeZone === undefined
        ? prior.displayTimeZone
        : input.displayTimeZone
      : null;

  return {
    timeZone,
    displayTimeZone,
    floating,
    endsFloating: kind === "time" && prior.floating && !floating,
    activity: prior.floating
      ? { from: prior.timeZone, to: timeZone }
      : { from: prior.displayTimeZone, to: displayTimeZone },
  };
}

/**
 * The calendar date of a stored date option. Date options are stored at UTC
 * midnight, but mixed polls used to store them at midnight in the poll's
 * zone; those are read in that zone.
 */
export function getStoredOptionDate(
  startTime: Date,
  pollTimeZone: string | null,
) {
  const isUtcMidnight = startTime.getTime() % (24 * 60 * 60 * 1000) === 0;
  return instantToWallTime(
    startTime,
    pollTimeZone && !isUtcMidnight ? pollTimeZone : "UTC",
  ).slice(0, 10);
}

/**
 * Legacy date options moved to UTC midnight on the date they show in
 * `pollTimeZone`. A poll left with only date options drops its zone, after
 * which its date options are read in UTC; rewriting the instant in place
 * keeps each option, and its votes, on the same date.
 */
export function getLegacyDateOptionFixes(
  options: { id: string; startTime: Date; duration: number }[],
  pollTimeZone: string | null,
) {
  if (!pollTimeZone) {
    return [];
  }
  return options.flatMap((option) => {
    if (option.duration !== 0) {
      return [];
    }
    const startTime = wallTimeToInstant(
      getStoredOptionDate(option.startTime, pollTimeZone),
      "UTC",
    );
    return startTime.getTime() === option.startTime.getTime()
      ? []
      : [{ id: option.id, startTime }];
  });
}

/**
 * A stored option encoded like the form encodes its options: timed options
 * as wall times in `timeZone`, date options as their calendar date.
 */
function encodeStoredOption(
  option: { startTime: Date; duration: number },
  timeZone: string | null,
  pollTimeZone: string | null,
) {
  if (option.duration === 0) {
    return getStoredOptionDate(option.startTime, pollTimeZone);
  }
  const start = instantToWallTime(option.startTime, timeZone ?? "UTC");
  return `${start}/${addMinutesToWallTime(start, option.duration)}`;
}

/**
 * Which stored options an edit deletes and which form options it adds.
 * The form's wall times are in `entryZone`, so a poll whose entry zone
 * changed by conversion keeps every option. A floating poll's wall times
 * carry no zone: giving it one reinterprets them, so every option is
 * stored again.
 *
 * Stored options can be identical. Each form option keeps one of them, the
 * earliest in `storedOptions`, and the rest are deleted.
 */
export function getOptionChanges({
  storedOptions,
  formOptions,
  entryZone,
  floating,
  pollTimeZone = null,
}: {
  storedOptions: { id: string; startTime: Date; duration: number }[];
  formOptions: DateTimeOption[];
  entryZone: string | null;
  floating: boolean;
  /** The zone stored on the poll, which legacy date options are encoded in. */
  pollTimeZone?: string | null;
}) {
  const encodedOptions = formOptions.map(encodeDateOption);

  if (floating && entryZone) {
    return {
      optionsToDelete: storedOptions.map(({ id }) => id),
      optionsToAdd: encodedOptions,
    };
  }

  const storedZone = floating ? null : entryZone;
  const encodedStored = storedOptions.map((option) => ({
    id: option.id,
    encoded: encodeStoredOption(option, storedZone, pollTimeZone),
  }));

  const unmatched = [...encodedOptions];
  const isKept = (encoded: string) => {
    const index = unmatched.indexOf(encoded);
    if (index === -1) {
      return false;
    }
    unmatched.splice(index, 1);
    return true;
  };

  return {
    optionsToDelete: encodedStored
      .filter(({ encoded }) => !isKept(encoded))
      .map(({ id }) => id),
    optionsToAdd: encodedOptions.filter(
      (encoded) => !encodedStored.some((stored) => stored.encoded === encoded),
    ),
  };
}

/**
 * The form's time slots starting at the same instants, as wall times in
 * `toZone`. Each keeps its wall duration, the length options are stored with.
 */
export function convertWallTimes({
  options,
  fromZone,
  toZone,
}: {
  options: DateTimeOption[];
  fromZone: string;
  toZone: string;
}): DateTimeOption[] {
  const convert = (wallTime: string) =>
    instantToWallTime(wallTimeToInstant(wallTime, fromZone), toZone);
  return options.map((option) => {
    if (option.type !== "timeSlot") {
      return option;
    }
    const start = convert(option.start);
    return {
      ...option,
      start,
      end: addMinutesToWallTime(
        start,
        wallTimeDiffInMinutes(option.start, option.end),
      ),
    };
  });
}

const MANAGED_POLL_PATH = /^\/polls\/([\w-]+)$/;

/**
 * The poll a path to its page names, or null for any other path. Takes a raw
 * query param, which is an array when it is repeated.
 */
export function getManagedPollIdFromPath(path: unknown) {
  if (typeof path !== "string") {
    return null;
  }
  return path.match(MANAGED_POLL_PATH)?.[1] ?? null;
}
