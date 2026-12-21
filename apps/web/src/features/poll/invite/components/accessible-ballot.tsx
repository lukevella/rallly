"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants, cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Alert, AlertDescription } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { Field, FieldLabel } from "@rallly/ui/field";
import { Input } from "@rallly/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
} from "@rallly/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@rallly/ui/popover";
import { SuccessCheck, SuccessCheckIcon } from "@rallly/ui/success-check";
import {
  CalendarCheckIcon,
  CalendarDaysIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  CircleXIcon,
  ClockIcon,
  HistoryIcon,
  LockIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "lucide-react";
import * as React from "react";
import { flushSync } from "react-dom";
import { Link } from "@/components/link";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { Spinner } from "@/components/spinner";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { AddToCalendarButton } from "@/features/calendars/components/add-to-calendar-button";
import { PollConferencingSummary } from "@/features/conferencing/components/poll-conferencing-summary";
import { PollTimesScope, usePollTimeZone } from "@/features/poll/client";
import { ChatBubble } from "@/features/poll/components/chat-bubble";
import { PollTimeZoneNote } from "@/features/poll/components/poll-time-zone-note";
import TruncatedLinkify from "@/features/poll/components/truncated-linkify";
import { MAX_RESPONSE_NOTE_LENGTH } from "@/features/poll/constants";
import type { FailureDetail } from "@/features/poll/invite/client";
import {
  ensureSession,
  runBallotAction,
  useBallotErrorMessage,
  useBallotState,
  useLinkToken,
  usePastOptions,
  useTimesChangedAt,
} from "@/features/poll/invite/client";
import { BallotBarOption } from "@/features/poll/invite/components/ballot-bar-option";
import { BallotOptionBreakdown } from "@/features/poll/invite/components/ballot-breakdown";
import {
  ballotBarButtonClassName,
  ballotToggleClassName,
} from "@/features/poll/invite/components/ballot-pill";
import { BallotResponseOptions } from "@/features/poll/invite/components/ballot-response-options";
import { BallotTimeControls } from "@/features/poll/invite/components/ballot-time-controls";
import type { BallotTimeValue } from "@/features/poll/invite/components/ballot-time-text";
import { BallotTimeText } from "@/features/poll/invite/components/ballot-time-text";
import { BallotTimesSection } from "@/features/poll/invite/components/ballot-times-section";
import { RequestEditLink } from "@/features/poll/invite/components/request-edit-link";
import type { Ballot, BallotVote } from "@/features/poll/invite/types";
import {
  availableCount,
  groupBallotOptions,
} from "@/features/poll/invite/utils";
import {
  addParticipantAction,
  deleteParticipantAction,
  renameParticipantAction,
  updateParticipantVotesAction,
} from "@/features/poll/participant/actions";
import type { PollDetails } from "@/features/poll/types";
import { TimeFormatSwitcher } from "@/features/poll/vote/components/time-format-switcher";
import {
  EventDate,
  EventTimeRange,
} from "@/features/scheduled-event/components/event-date-time";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import {
  formatDateParts,
  formatDateTime,
  formatDuration,
  formatTimeRangeEnds,
} from "@/lib/datetime/format";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import {
  BallotBreakdownPopover,
  createBallotBreakdownHandle,
} from "./ballot-count";
import {
  BallotVotePickerMenu,
  createBallotVotePickerHandle,
} from "./ballot-vote-picker";
import type { BallotVoteSource } from "./ballot-vote-row";
import { BallotVoteRow } from "./ballot-vote-row";
import { VoteSummary } from "./vote-summary";

/** Inset as far from the right as from the top, so the button sits square in the field. */
const fieldAddonClassName = "pr-1.5 has-[>button]:mr-0";
const fieldIconButtonClassName = "text-muted-foreground";

/**
 * From lg the card resizes between steps first (320ms), and the next step waits
 * for it, hidden meanwhile. Without motion the card doesn't animate, so no wait.
 */
const stepAfterCardClassName =
  "lg:fill-mode-backwards lg:[animation-delay:320ms] motion-reduce:[animation-delay:0ms]";

/** The card is briefly smaller than its content as it resizes, so no scrollbar flashes. */
const pauseScrollWhileResizingClassName =
  "lg:[[data-resizing]_&]:overflow-hidden";

/**
 * The panels that scroll from lg. The gutter is kept while scrolling is paused,
 * so a scrollbar coming or going cannot reflow them.
 */
const panelScrollbarClassName =
  "lg:[scrollbar-gutter:stable] lg:[scrollbar-width:thin] lg:[scrollbar-color:var(--color-gray-300)_transparent] dark:lg:[scrollbar-color:var(--color-gray-700)_transparent]";

/** The fields' own fill, which the input group's control drops. */
const fieldGroupClassName = "bg-white dark:bg-foreground/5";

/**
 * Disabled shortcuts stay focusable so turning one off can't drop focus to the page,
 * which renders aria-disabled instead of the native attribute the styles key on.
 */
const shortcutClassName =
  "shrink-0 aria-disabled:pointer-events-none aria-disabled:opacity-50";

const factIconClassName =
  "mt-[calc((1lh-1rem)/2)] size-4 shrink-0 text-muted-foreground";

type FieldError = { field: "name" | "email" | "votes"; message: string };

/**
 * The voting form built for screen readers first: native controls in document
 * order, headings to navigate by, one fieldset per option that names its full
 * date and time, and no visual-only state. Nothing is hidden behind a dialog or
 * a second step, so the whole task can be read and answered in one pass.
 */
export function AccessibleBallot({
  poll,
  ballot,
  description,
  lockup,
  sidebarFooter,
  showCreatePollPrompt,
  defaultName,
  defaultEmail,
}: {
  poll: PollDetails;
  ballot: Ballot;
  /** The space and title, in place of the title on its own. */
  lockup: React.ReactNode;
  /** Pinned to the foot of the sidebar from lg. */
  sidebarFooter?: React.ReactNode;
  /** An invitation to make a poll, where the page still credits Rallly. */
  showCreatePollPrompt: boolean;
  /** A signed-in viewer's own details, which a new response starts with. */
  defaultName?: string;
  defaultEmail?: string;
  description: React.ReactNode;
}) {
  const { t } = useTranslation("invite");
  const token = useLinkToken();
  const errorMessage = useBallotErrorMessage();
  const state = useBallotState({ ballot });
  const past = usePastOptions({ ballot });
  // Past times open from the toggle in `past`; upcoming ones start open.
  const [upcomingOpen, setUpcomingOpen] = React.useState(true);
  const { locale, timeFormat } = useDateTimeConfig();
  // The zone the poll's times show in, and the viewer's own, which a
  // response is saved with.
  const { timeZone: shownTimeZone, viewerTimeZone } = usePollTimeZone();

  const [errors, setErrors] = React.useState<FieldError[]>([]);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [pending, setPendingState] = React.useState(false);
  const pendingRef = React.useRef(false);
  const setPending = (value: boolean) => {
    pendingRef.current = value;
    setPendingState(value);
  };
  // Set when a response is created, so a submit that reaches a handler from
  // before the saved mode rendered cannot create a second one.
  const createdRef = React.useRef(false);
  React.useEffect(() => {
    if (state.mode === "saved") createdRef.current = false;
  }, [state.mode]);
  const [showNote, setShowNote] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const deleteDialog = useDialog();
  const detailsDialog = useDialog();
  const [savingDetails, setSavingDetails] = React.useState(false);
  const [detailsError, setDetailsError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const formMessageRef = React.useRef<HTMLDivElement>(null);
  const formHeadingRef = React.useRef<HTMLHeadingElement>(null);
  const barTextRef = React.useRef<HTMLDivElement>(null);
  const thanksHeadingRef = React.useRef<HTMLHeadingElement>(null);
  // What was just saved, said above the answers until the page is left: a first
  // response or a change to one. A later visit has only the response bar.
  const [justSaved, setJustSaved] = React.useState<
    "response" | "changes" | null
  >(null);
  const sidebarRef = React.useRef<HTMLDivElement>(null);
  const [sidebarScrolls, setSidebarScrolls] = React.useState(false);

  React.useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!past.ready || !sidebar) return;
    const update = () =>
      setSidebarScrolls(sidebar.scrollHeight > sidebar.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, [past.ready]);
  const answersRef = React.useRef<HTMLDivElement>(null);
  const [answersScroll, setAnswersScroll] = React.useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: what is listed changes the content, which the observer on the panel itself can't see
  React.useEffect(() => {
    const answers = answersRef.current;
    if (!past.ready || !answers) return;
    const update = () =>
      setAnswersScroll(answers.scrollHeight > answers.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(answers);
    return () => observer.disconnect();
  }, [past.ready, past.show, upcomingOpen, state.mode]);
  const detailsHeadingRef = React.useRef<HTMLHeadingElement>(null);
  // A new response answers the options first, then says who it is from.
  const [onDetailsStep, setOnDetailsStep] = React.useState(false);
  // The whole form moves, card included: forward, answers leave up and details
  // arrive from below; back is the reverse.
  const [stepExit, setStepExit] = React.useState<"forward" | "back" | null>(
    null,
  );
  const [cameBack, setCameBack] = React.useState(false);
  // The arriving step, until its slide in ends.
  const [stepEntering, setStepEntering] = React.useState(false);
  const mainRef = React.useRef<HTMLElement>(null);
  // The card's size before a step change, so it can morph to the next one.
  const cardBefore = React.useRef<DOMRect | null>(null);
  const finishStepExit = React.useCallback((direction: "forward" | "back") => {
    cardBefore.current = mainRef.current?.getBoundingClientRect() ?? null;
    setStepExit(null);
    setStepEntering(true);
    setCameBack(direction === "back");
    setOnDetailsStep(direction === "forward");
  }, []);
  // In case the slide in never ends, the panels must still scroll again. An
  // exit that interrupts it disarms the timer, and the next entry restarts it.
  React.useEffect(() => {
    if (!stepEntering || stepExit) return;
    const timeout = setTimeout(() => setStepEntering(false), 1500);
    return () => clearTimeout(timeout);
  }, [stepEntering, stepExit]);
  // A step sliding in or out overflows the panels, so they don't scroll meanwhile.
  const stepMoving = stepExit !== null || stepEntering;
  // In case the exit never runs, the step must still move on.
  React.useEffect(() => {
    if (!stepExit) return;
    const timeout = setTimeout(() => finishStepExit(stepExit), 400);
    return () => clearTimeout(timeout);
  }, [stepExit, finishStepExit]);
  // transition-none because a duration alone would also transition the box's
  // size as the step changes.
  const stepMotion = stepExit
    ? cn(
        "fade-out animate-out fill-mode-forwards transition-none duration-200 ease-out-ui",
        stepExit === "forward"
          ? "motion-safe:slide-out-to-top-6"
          : "motion-safe:slide-out-to-bottom-6",
      )
    : onDetailsStep
      ? cn(
          "fade-in motion-safe:slide-in-from-bottom-6 animate-in transition-none duration-300 ease-out-ui",
          stepAfterCardClassName,
        )
      : cameBack
        ? cn(
            "fade-in motion-safe:slide-in-from-top-6 animate-in transition-none duration-300 ease-out-ui",
            stepAfterCardClassName,
          )
        : undefined;
  // From lg the card is centred, so as it narrows both edges move in and the
  // sidebar travels with the left one. The cards inside are what resize, and
  // the frame around them follows, so it never clips them. Before paint, so it
  // never jumps first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the step changes
  React.useLayoutEffect(() => {
    const from = cardBefore.current;
    cardBefore.current = null;
    const card = mainRef.current;
    if (
      !from ||
      !card ||
      !window.matchMedia("(min-width: 64rem)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const to = card.getBoundingClientRect();
    if (from.width === to.width && from.height === to.height) return;
    card.dataset.resizing = "";
    const animation = card.animate(
      {
        width: [`${from.width}px`, `${to.width}px`],
        height: [`${from.height}px`, `${to.height}px`],
      },
      { duration: 320, easing: "cubic-bezier(0.77, 0, 0.175, 1)" },
    );
    const done = () => delete card.dataset.resizing;
    animation.addEventListener("finish", done);
    animation.addEventListener("cancel", done);
  }, [onDetailsStep, justSaved]);
  const previousStep = React.useRef(onDetailsStep);
  if (onDetailsStep && state.mode !== "new") {
    setOnDetailsStep(false);
  }

  // Each step replaces the other, so focus moves to where the step starts.
  React.useEffect(() => {
    if (previousStep.current === onDetailsStep) return;
    previousStep.current = onDetailsStep;
    window.scrollTo(0, 0);
    document.querySelector("[data-invite-answers]")?.scrollTo(0, 0);
    if (onDetailsStep) {
      // On a touch screen the field would open the keyboard over the page.
      const target = window.matchMedia("(pointer: fine)").matches
        ? document.getElementById("name")
        : detailsHeadingRef.current;
      target?.focus();
    } else if (state.mode === "new") formHeadingRef.current?.focus();
  }, [onDetailsStep, state.mode]);

  const backToAvailability = () => {
    if (stepExit) return;
    capture("poll_vote:details_back_click");
    setErrors([]);
    setSaveError(null);
    setStepExit("back");
  };

  const displayTimeZone =
    ballot.isDatePoll || ballot.floating
      ? "UTC"
      : (shownTimeZone ?? getBrowserTimeZone());
  // EventDate and its kin read null as wall times shown unconverted.
  const eventTimeZone = ballot.floating ? null : displayTimeZone;

  const timesChangedAt = useTimesChangedAt(`${displayTimeZone}|${timeFormat}`);

  const date = (iso: string, preset: "dateFull" | "weekdayMonthDay") =>
    formatDateTime(new Date(iso), {
      preset,
      locale,
      timeFormat,
      timeZone: displayTimeZone,
    });
  const time = (value: Date) =>
    formatDateTime(value, {
      preset: "time",
      locale,
      timeFormat,
      timeZone: displayTimeZone,
    });

  /** Written out in words: readers skip or mangle the en dash in a range. */
  const optionLabel = (option: Ballot["options"][number]) => {
    const start = new Date(option.startTime);
    if (ballot.isDatePoll || option.duration === 0) {
      return date(option.startTime, "dateFull");
    }
    const end = new Date(start.getTime() + option.duration * 60_000);
    const startDate = date(option.startTime, "dateFull");
    const endDate = date(end.toISOString(), "dateFull");
    // Words, not the "+1" a row shows, for an end on a later day.
    return endDate === startDate
      ? t("screenReaderOptionLabel", {
          defaultValue: "{date}, {start} to {end}",
          date: startDate,
          start: time(start),
          end: time(end),
        })
      : t("screenReaderOptionOvernightLabel", {
          defaultValue: "{date}, {start} to {endDate}, {end}",
          date: startDate,
          start: time(start),
          endDate,
          end: time(end),
        });
  };

  const answerLabels: Record<BallotVote, string> = {
    yes: t("yes", { defaultValue: "Yes" }),
    ifNeedBe: t("ifNeedBe", { defaultValue: "If need be" }),
    no: t("no", { defaultValue: "No" }),
  };
  const votable = ballot.options.filter((option) => !past.ids.has(option.id));
  const answeredCount = votable.filter(
    (option) => state.answers[option.id],
  ).length;
  const active = state.active;
  const isNew = state.mode === "new";
  const hasChanges = state.hasChanges;

  // Plain properties, not groups: a guest's events are personless, and PostHog
  // drops group associations without person processing.
  const capture = (event: string, properties?: Record<string, unknown>) => {
    posthog?.capture(event, {
      poll_id: ballot.pollId,
      tier: poll.space?.tier,
      option_count: ballot.options.length,
      is_date_poll: ballot.isDatePoll,
      has_response: Boolean(active),
      ...properties,
    });
  };
  const usedMarkAll = React.useRef(false);
  // How each answer changed since the last save was last given, so a save
  // can say whether people pick from the menu or cycle the row to get there.
  // A shortcut's answers are left out: used_mark_all covers those. Saving
  // changes counts only the answers that differ from the saved response, the
  // same test that decides there is something to save.
  const answerSources = React.useRef<Record<string, BallotVoteSource>>({});
  const sourcesBeforeShortcut = React.useRef<Record<
    string,
    BallotVoteSource
  > | null>(null);
  const answerSourceCounts = (
    votes: { optionId: string; type: BallotVote }[],
    { onlyChanged }: { onlyChanged: boolean },
  ) => {
    const counts = {
      answers_via_row: 0,
      answers_via_menu: 0,
      answers_via_key: 0,
      if_need_be_via_row: 0,
      if_need_be_via_menu: 0,
      if_need_be_via_key: 0,
    };
    for (const vote of votes) {
      const source = answerSources.current[vote.optionId];
      if (!source) continue;
      if (
        onlyChanged &&
        vote.type === (state.savedAnswers[vote.optionId] ?? "no")
      ) {
        continue;
      }
      counts[`answers_via_${source}`]++;
      if (vote.type === "ifNeedBe") counts[`if_need_be_via_${source}`]++;
    }
    return counts;
  };
  const trackedPast = {
    ...past,
    toggle: () => {
      capture("poll_vote:past_times_toggle", { show: !past.show });
      past.toggle();
    },
  };
  const hadChanges = React.useRef(hasChanges);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as a saved response starts to change
  React.useEffect(() => {
    if (hasChanges && !hadChanges.current) {
      capture("poll_vote:response_edit_start");
    }
    hadChanges.current = hasChanges;
  }, [hasChanges]);
  // Not while there are changes to save: it would say saved over unsaved answers.
  const notice = active && ballot.canRespond && !hasChanges ? justSaved : null;
  // A first response is thanked in place of the form, until the viewer goes
  // back to it. The thanks is as short as the details step, so the card and a
  // phone's page are laid out the same way for both.
  const showThanks = notice === "response";
  const compactCard = onDetailsStep || showThanks;
  const showShortcuts = isNew && votable.length > 1;
  // The option the organizer picked, where the event still lines up with one.
  const eventStart =
    poll.status === "scheduled" ? poll.event?.start.getTime() : undefined;
  const chosenOptionId =
    eventStart === undefined
      ? undefined
      : ballot.options.find(
          // Two options can start together and run for different lengths.
          (option) =>
            new Date(option.startTime).getTime() === eventStart &&
            option.duration === poll.event?.duration,
        )?.id;
  const showFooter = isNew || hasChanges || Boolean(saveError);
  const barState = !ballot.canRespond
    ? poll.status === "scheduled"
      ? "scheduled"
      : poll.status === "canceled"
        ? "canceled"
        : "closed"
    : hasChanges
      ? "unsaved"
      : active
        ? "saved"
        : past.ready && votable.length === 0
          ? "passed"
          : "new";
  // The status bar heads the answers: where the poll stands, and where the
  // viewer's response stands in it. One line, one icon, one size. Before a
  // response there is nothing to say. A line by the submit button offers a
  // lost edit link back instead, which an invite link never needs: it names its
  // response.
  const hasBar = !compactCard && barState !== "new";
  const barNote =
    (barState === "saved" || barState === "unsaved") && active?.note
      ? active.note
      : null;
  const showEditLinkRequest = !compactCard && barState === "new" && !token;
  const barMuted = "text-muted-foreground";
  const barGreen = "text-green-600 dark:text-green-400";
  // Colour is on the icon alone, and the words always say the same thing.
  const barIcon = {
    new: { Icon: CalendarDaysIcon, className: barMuted },
    saved: { Icon: CircleCheckIcon, className: barGreen },
    unsaved: {
      Icon: PencilIcon,
      className: "text-amber-600 dark:text-amber-400",
    },
    passed: { Icon: HistoryIcon, className: barMuted },
    closed: { Icon: LockIcon, className: barMuted },
    scheduled: { Icon: CalendarCheckIcon, className: barGreen },
    canceled: {
      Icon: CircleXIcon,
      className: "text-rose-600 dark:text-rose-400",
    },
  }[barState];
  const compactOnPhone = compactCard;
  const noChangesToSave = !isNew && !hasChanges;
  const hasUnsavedAnswers = isNew ? answeredCount > 0 : hasChanges;

  // Saving and discarding both take away the button that was pressed, and a
  // first response replaces the whole step. Focus goes to what names the result,
  // without scrolling, and stays put when it is still on something in the page.
  // A shortcut says what it did, which is not to be talked over.
  const shortcutSpoke = React.useRef(false);
  const settled = React.useRef({ mode: state.mode, notice, hasChanges });
  React.useEffect(() => {
    const before = settled.current;
    settled.current = { mode: state.mode, notice, hasChanges };
    const spoke = shortcutSpoke.current;
    shortcutSpoke.current = false;
    if (!before.hasChanges && hasChanges && !spoke) {
      // Once, when the first change is made: the buttons to save or discard
      // have appeared after the options.
      setStatus(
        t("voteUnsavedChanges", {
          defaultValue:
            "You have unsaved changes. Save or discard them after the options.",
        }),
      );
    }
    const modeChanged = before.mode !== state.mode;
    const resolved = before.hasChanges && !hasChanges;
    const noticeShown = !before.notice && Boolean(notice);
    if (!modeChanged && !resolved && !noticeShown) return;
    const focused = document.activeElement;
    if (
      !modeChanged &&
      focused &&
      focused !== document.body &&
      focused !== formHeadingRef.current
    ) {
      return;
    }
    const target =
      state.mode === "new"
        ? formHeadingRef.current
        : ((notice === "response"
            ? thanksHeadingRef.current
            : notice === "changes"
              ? barTextRef.current
              : null) ?? formHeadingRef.current);
    target?.focus({ preventScroll: true });
  }, [state.mode, notice, hasChanges, t]);
  React.useEffect(() => {
    if (!hasUnsavedAnswers) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedAnswers]);

  // The answers a shortcut replaced; null while no shortcut is on.
  const [answersBeforeShortcut, setAnswersBeforeShortcut] =
    React.useState<Record<string, BallotVote> | null>(null);
  const allMarked = (vote: BallotVote) =>
    votable.length > 0 &&
    votable.every((option) => state.answers[option.id] === vote);
  // Only a shortcut can be undone: every option answered the same by hand has
  // nothing to go back to, so its button is disabled.
  const shortcutOn = (vote: BallotVote) =>
    answersBeforeShortcut !== null && allMarked(vote);
  const shortcutIdle = (vote: BallotVote) =>
    allMarked(vote) && !shortcutOn(vote);

  // An answer given by hand keeps what the shortcut did, so turning it off can
  // no longer take it back over the top of that edit.
  const { setVote } = state;
  // What is being saved is what stays, so answers hold still until it lands.
  // Read from a ref so the handler, and every row given it, stays the same.
  const onVote = React.useCallback(
    (optionId: string, vote: BallotVote, from: BallotVoteSource) => {
      if (pendingRef.current) {
        if (from !== "row") {
          setStatus(
            t("voteSaveInProgress", {
              defaultValue:
                "Your answers are still saving. Try again when that finishes.",
            }),
          );
        }
        return;
      }
      setAnswersBeforeShortcut(null);
      answerSources.current[optionId] = from;
      setVote(optionId, vote);
    },
    [setVote, t],
  );
  // One menu for every row's mark, so a long poll doesn't mount one per row.
  const [pickerHandle] = React.useState(createBallotVotePickerHandle);
  const [focusedRowId, setFocusedRowId] = React.useState<string | null>(null);
  const onPick = React.useCallback(
    (optionId: string, vote: BallotVote, via: "menu" | "key") =>
      onVote(optionId, vote, via),
    [onVote],
  );

  // Turning a shortcut off puts back whatever it replaced, so pressing one by
  // mistake costs nothing. Switching between them keeps the original answers.
  const markAll = (vote: "yes" | "no") => {
    if (pending) return;
    shortcutSpoke.current = true;
    if (allMarked(vote)) {
      if (!answersBeforeShortcut) return;
      const before = answersBeforeShortcut;
      capture("poll_vote:mark_all_click", { answer: vote, undo: true });
      answerSources.current = sourcesBeforeShortcut.current ?? {};
      sourcesBeforeShortcut.current = null;
      state.setVotes(
        Object.fromEntries(
          votable.map((option) => [option.id, before[option.id] ?? null]),
        ),
      );
      setAnswersBeforeShortcut(null);
      setStatus(
        t("screenReaderAnswersRestored", {
          defaultValue: "Your earlier answers are back",
        }),
      );
      return;
    }
    if (!answersBeforeShortcut) {
      setAnswersBeforeShortcut(state.answers);
      sourcesBeforeShortcut.current = answerSources.current;
    }
    // Only the options the shortcut answers lose their source: a past time
    // answered by hand keeps its answer, so it keeps how it was given.
    const replaced = new Set(votable.map((option) => option.id));
    answerSources.current = Object.fromEntries(
      Object.entries(answerSources.current).filter(([id]) => !replaced.has(id)),
    );
    usedMarkAll.current = true;
    capture("poll_vote:mark_all_click", { answer: vote, undo: false });
    state.setVotes(
      Object.fromEntries(votable.map((option) => [option.id, vote])),
    );
    setStatus(
      t("screenReaderMarkedAll", {
        defaultValue:
          "{count, plural, one {# option set to {answer}} other {All # options set to {answer}}}",
        count: votable.length,
        answer: answerLabels[vote],
      }),
    );
  };

  const fail = (nextErrors: FieldError[], nextSaveError: string | null) => {
    setErrors(nextErrors);
    setSaveError(nextSaveError);
    if (nextErrors.length > 0) {
      capture("poll_vote:form_error", {
        step: onDetailsStep ? "details" : "answers",
        fields: nextErrors.map((error) => error.field),
      });
    }
    // After the errors have rendered. A field's error is read out as its
    // description; one with no field gets focus on the message itself.
    const first = nextErrors[0]?.field;
    requestAnimationFrame(() => {
      const target =
        first === "name" || first === "email"
          ? document.getElementById(first)
          : formMessageRef.current;
      target?.focus();
    });
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current || createdRef.current || stepExit || noChangesToSave)
      return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const nextErrors: FieldError[] = [];

    if (answeredCount === 0) {
      nextErrors.push({
        field: "votes",
        message: t("screenReaderErrorNoAnswers", {
          defaultValue: "Answer at least one option.",
        }),
      });
    }
    if (isNew && !onDetailsStep) {
      if (nextErrors.length > 0) {
        fail(nextErrors, null);
        return;
      }
      setErrors([]);
      setSaveError(null);
      setStepExit("forward");
      // Same name and properties as the old page, so the two compare.
      posthog?.capture("poll_response:form_open", {
        poll_id: ballot.pollId,
        require_email: ballot.requireParticipantEmail,
        tier: poll.space?.tier,
      });
      return;
    }
    if (isNew) {
      if (!String(data.get("name") ?? "").trim()) {
        nextErrors.push({
          field: "name",
          message: t("screenReaderErrorName", {
            defaultValue: "Enter your name.",
          }),
        });
      }
      const email = form.elements.namedItem("email") as HTMLInputElement;
      if (ballot.requireParticipantEmail && !email.value.trim()) {
        nextErrors.push({
          field: "email",
          message: t("screenReaderErrorEmailMissing", {
            defaultValue: "Enter your email address.",
          }),
        });
      } else if (!email.validity.valid) {
        nextErrors.push({
          field: "email",
          message: t("screenReaderErrorEmailInvalid", {
            defaultValue:
              "Enter an email address in the format name@example.com.",
          }),
        });
      }
    }
    if (nextErrors.length > 0) {
      fail(nextErrors, null);
      return;
    }

    const votes = ballot.options.map((option) => ({
      optionId: option.id,
      type: state.answers[option.id] ?? ("no" as const),
    }));

    setPending(true);
    setErrors([]);
    setSaveError(null);
    // So what this save announces reads as new, even with the same words.
    setStatus("");
    let result:
      | { ok: true }
      | { ok: false; reason: string; detail?: FailureDetail };
    if (isNew) {
      const session = await ensureSession();
      const created = session.ok
        ? await runBallotAction(() =>
            addParticipantAction({
              pollId: ballot.pollId,
              name: String(data.get("name") ?? ""),
              email: String(data.get("email") ?? ""),
              note: String(data.get("note") ?? ""),
              timeZone: viewerTimeZone ?? undefined,
              token,
              votes,
            }),
          )
        : session;
      if (created.ok) {
        createdRef.current = true;
        state.markCreated({
          id: created.participant.id,
          name: String(data.get("name") ?? "").trim(),
          note: String(data.get("note") ?? "").trim() || null,
        });
      }
      result = created;
    } else {
      const participantId = state.activeResponseId;
      result = participantId
        ? await runBallotAction(() =>
            updateParticipantVotesAction({ participantId, votes, token }),
          )
        : {
            ok: false,
            reason: "unknown",
            detail: { cause: "no_active_response" },
          };
      if (result.ok) state.markSaved();
    }
    setPending(false);
    if (!result.ok) {
      capture("poll_vote:save_error", {
        reason: result.reason,
        is_new: isNew,
        online: navigator.onLine,
        ...result.detail,
      });
      fail([], errorMessage(result.reason));
      return;
    }
    setAnswersBeforeShortcut(null);
    setJustSaved(isNew ? "response" : "changes");
    if (isNew) {
      // poll_response_submit is captured on the server under the guest's user
      // id, so it can't be joined to the browser's $pageview.
      // The same name as the old page, so the two compare. What the response
      // holds goes with it, since the server's copy can't be joined either.
      const countOf = (type: BallotVote) =>
        votes.filter((vote) => vote.type === type).length;
      capture("poll_response:form_submit", {
        yes_count: countOf("yes"),
        if_need_be_count: countOf("ifNeedBe"),
        no_count: countOf("no"),
        used_mark_all: usedMarkAll.current,
        has_note: Boolean(String(data.get("note") ?? "").trim()),
        ...answerSourceCounts(votes, { onlyChanged: false }),
      });
    } else {
      capture(
        "poll_vote:changes_save",
        answerSourceCounts(votes, { onlyChanged: true }),
      );
    }
    answerSources.current = {};
    sourcesBeforeShortcut.current = null;
    // The next response, after this one is deleted, starts with none used.
    usedMarkAll.current = false;
    setStatus(
      isNew
        ? t("voteNoticeResponseSaved", { defaultValue: "Response saved" })
        : t("voteNoticeChangesSaved", { defaultValue: "Changes saved" }),
    );
  };

  const discardChanges = () => {
    capture("poll_vote:changes_discard");
    answerSources.current = {};
    sourcesBeforeShortcut.current = null;
    setErrors([]);
    setSaveError(null);
    setAnswersBeforeShortcut(null);
    state.discardChanges();
    setStatus(
      t("voteChangesDiscarded", {
        defaultValue: "Your saved answers are back",
      }),
    );
  };

  const errorFor = (field: FieldError["field"]) =>
    errors.find((error) => error.field === field);

  // Past times wait under their collapsed header until asked for, even when
  // nothing else is left. The time that was picked always shows, passed or
  // not: it is the answer the page is there to give.
  const shownOptions = !past.ready
    ? []
    : past.show
      ? ballot.options
      : ballot.options.filter(
          (option) => !past.ids.has(option.id) || option.id === chosenOptionId,
        );
  // Past and upcoming times group apart, so a day that is half over shows
  // under both, either side of the divider.
  const groupOptions = (options: Ballot["options"]) =>
    groupBallotOptions({
      options,
      isDatePoll: ballot.isDatePoll,
      timeZone: displayTimeZone,
    });
  const pastGroups = groupOptions(
    shownOptions.filter((option) => past.ids.has(option.id)),
  );
  const upcomingGroups = groupOptions(
    shownOptions.filter((option) => !past.ids.has(option.id)),
  );
  const groups = [...pastGroups, ...upcomingGroups];
  // Past times sit under a header that collapses them, and upcoming ones
  // under their own beside it. Opening the past one shows the past times.
  const renderGroups = (
    renderGroup: (
      group: (typeof groups)[number],
      index: number,
    ) => React.ReactNode,
  ) =>
    past.ids.size > 0 ? (
      <>
        <BallotTimesSection
          kind="past"
          count={past.ids.size}
          open={past.show}
          onToggle={trackedPast.toggle}
        >
          {pastGroups.map(renderGroup)}
        </BallotTimesSection>
        {votable.length > 0 ? (
          <BallotTimesSection
            kind="upcoming"
            count={votable.length}
            open={upcomingOpen}
            onToggle={() => setUpcomingOpen((open) => !open)}
          >
            {upcomingOpen
              ? upcomingGroups.map((group, index) =>
                  renderGroup(group, pastGroups.length + index),
                )
              : null}
          </BallotTimesSection>
        ) : null}
      </>
    ) : (
      groups.map(renderGroup)
    );
  const optionsById = new Map(ballot.options.map((o) => [o.id, o]));
  // The rows share one Tab stop, kept on the last one focused while it is
  // shown and on the first otherwise.
  const shownRowIds = (
    past.ids.size > 0
      ? [...pastGroups, ...(upcomingOpen ? upcomingGroups : [])]
      : groups
  ).flatMap((group) => group.optionIds);
  const tabStopId =
    focusedRowId !== null && shownRowIds.includes(focusedRowId)
      ? focusedRowId
      : shownRowIds[0];

  /** What a row shows on screen; the day heading above it carries the date. */
  const rowTimeLabel = (option: Ballot["options"][number]): BallotTimeValue => {
    if (ballot.isDatePoll) {
      // The month heading carries the month; the row needs only the day.
      const { day, weekday } = formatDateParts(new Date(option.startTime), {
        locale,
        timeZone: displayTimeZone,
      });
      return { day, weekday };
    }
    if (option.duration === 0) {
      return date(option.startTime, "weekdayMonthDay");
    }
    const start = new Date(option.startTime);
    return formatTimeRangeEnds(
      start,
      new Date(start.getTime() + option.duration * 60_000),
      { locale, timeFormat, timeZone: displayTimeZone },
    );
  };

  const dayHeading = (
    first: Ballot["options"][number] | undefined,
    key: string,
  ) =>
    !first
      ? key
      : ballot.isDatePoll
        ? formatDateTime(new Date(first.startTime), {
            preset: "monthYear",
            locale,
            timeFormat,
            timeZone: displayTimeZone,
          })
        : date(first.startTime, "weekdayMonthDay");

  const total =
    ballot.responseCount + (state.canChange && !state.activeResponseId ? 1 : 0);

  // Who answered what, for options whose count opens it. Not when the poll
  // withholds other people's names: there would be no one to list.
  // The breakdown itself is worked out inside the popover, only while it is open.
  const breakdownFloating =
    ballot.tallies && !ballot.hideParticipants
      ? ballot.isDatePoll || ballot.floating
      : undefined;
  // One popover for every count, so a long poll doesn't mount one per row.
  const [breakdownHandle] = React.useState(createBallotBreakdownHandle);

  // Outside the voting form: React events cross portals, so the form in here
  // would submit that one too.
  const responseDialogs = active ? (
    <>
      <Dialog {...detailsDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans
                ns="invite"
                i18nKey="screenReaderChangeName"
                defaults="Change name"
              />
            </DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const name = String(
                new FormData(event.currentTarget).get("name") ?? "",
              );
              setSavingDetails(true);
              setDetailsError(null);
              const result = await runBallotAction(() =>
                renameParticipantAction({
                  participantId: active.id,
                  name,
                  token,
                }),
              );
              setSavingDetails(false);
              if (!result.ok) {
                setDetailsError(errorMessage(result.reason ?? ""));
                return;
              }
              detailsDialog.dismiss();
              capture("poll_vote:name_save");
              setStatus(
                t("screenReaderNameUpdated", {
                  defaultValue: "Your name was updated",
                }),
              );
            }}
          >
            <Field>
              <FieldLabel htmlFor="details-name">
                <Trans ns="invite" i18nKey="name" defaults="Name" />
              </FieldLabel>
              <Input
                id="details-name"
                name="name"
                required
                maxLength={100}
                autoComplete="name"
                {...passwordManagerIgnoreProps}
                defaultValue={active.name}
              />
            </Field>
            {detailsError ? (
              <p
                role="alert"
                className="text-rose-700 text-sm dark:text-rose-400"
              >
                {detailsError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                data-replay-unmask=""
                type="button"
                onClick={detailsDialog.dismiss}
              >
                <Trans ns="invite" i18nKey="cancel" defaults="Cancel" />
              </Button>
              <Button
                data-replay-unmask=""
                type="submit"
                variant="primary"
                loading={savingDetails}
              >
                <Trans ns="invite" i18nKey="save" defaults="Save" />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog {...deleteDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans
                ns="invite"
                i18nKey="screenReaderDeleteAnswersTitle"
                defaults="Delete your answers?"
              />
            </DialogTitle>
            <DialogDescription>
              <Trans
                ns="invite"
                i18nKey="screenReaderDeleteAnswersDescription"
                defaults="The organizer will no longer see them. This cannot be undone."
              />
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p
              role="alert"
              className="text-rose-700 text-sm dark:text-rose-400"
            >
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <Button data-replay-unmask="" onClick={deleteDialog.dismiss}>
              <Trans ns="invite" i18nKey="cancel" defaults="Cancel" />
            </Button>
            <Button
              data-replay-unmask=""
              variant="destructive"
              className="text-white dark:bg-rose-600 dark:hover:bg-rose-700"
              loading={deleting}
              onClick={async () => {
                setDeleting(true);
                setDeleteError(null);
                const result = await runBallotAction(() =>
                  deleteParticipantAction({
                    participantId: active.id,
                    token,
                  }),
                );
                setDeleting(false);
                if (!result.ok) {
                  setDeleteError(errorMessage(result.reason ?? ""));
                  return;
                }
                deleteDialog.dismiss();
                capture("poll_vote:response_delete");
                usedMarkAll.current = false;
                answerSources.current = {};
                sourcesBeforeShortcut.current = null;
                setJustSaved(null);
                setStatus(
                  t("screenReaderAnswersDeleted", {
                    defaultValue: "Your answers were deleted",
                  }),
                );
              }}
            >
              <Trans ns="invite" i18nKey="delete" defaults="Delete" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  ) : null;

  // On the sidebar with the answers, and on the card with the details step.
  const eventFacts = (
    <>
      {poll.location ? (
        <div className="order-2">
          <dt className="sr-only">
            <Trans
              ns="invite"
              i18nKey="eventHeaderLocation"
              defaults="Location"
            />
          </dt>
          <dd className="flex items-start gap-2">
            <MapPinIcon aria-hidden="true" className={factIconClassName} />
            <span className="min-w-0">
              <TruncatedLinkify>{poll.location}</TruncatedLinkify>
            </span>
          </dd>
        </div>
      ) : null}
      {ballot.options[0] &&
      ballot.options.every(
        (option) =>
          option.duration > 0 &&
          option.duration === ballot.options[0]?.duration,
      ) ? (
        <div className="order-1">
          <dt className="sr-only">
            <Trans
              ns="invite"
              i18nKey="eventHeaderDuration"
              defaults="Duration"
            />
          </dt>
          <dd className="flex items-start gap-2">
            <ClockIcon aria-hidden="true" className={factIconClassName} />
            <span className="min-w-0">
              {formatDuration(ballot.options[0].duration, locale)}
            </span>
          </dd>
        </div>
      ) : null}
      {poll.conferencing ? (
        <div className="order-3">
          <dt className="sr-only">
            <Trans
              ns="invite"
              i18nKey="eventHeaderVideoCall"
              defaults="Video call"
            />
          </dt>
          {/* The summary's leading icon is a direct child: sized and coloured like the other facts. */}
          <dd className="flex items-start gap-2 [&>svg]:mt-[calc((1lh-1rem)/2)] [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
            <PollConferencingSummary
              conferencing={poll.conferencing}
              meetingUri={poll.event?.conferencingUri}
            />
          </dd>
        </div>
      ) : null}
    </>
  );

  // What an email gets someone: shown in the popover and read as the field's description.
  const emailBenefits = (
    <ul className="flex flex-col gap-2 text-muted-foreground">
      <li className="flex gap-2">
        <CheckIcon
          aria-hidden="true"
          className="mt-[calc((1lh-1rem)/2)] size-4 shrink-0 text-green-600 dark:text-green-400"
        />
        <Trans
          ns="invite"
          i18nKey="voteEmailBenefitEdit"
          defaults="Edit your response later"
        />
      </li>
      <li className="flex gap-2">
        <CheckIcon
          aria-hidden="true"
          className="mt-[calc((1lh-1rem)/2)] size-4 shrink-0 text-green-600 dark:text-green-400"
        />
        <Trans
          ns="invite"
          i18nKey="voteEmailBenefitFinalTime"
          defaults="Get notified when a time is picked"
        />
      </li>
    </ul>
  );

  const timeZoneNote = ballot.isDatePoll ? null : (
    <PollTimeZoneNote
      onChange={(id) => {
        capture("poll_vote:time_zone_change", { time_zone: id });
        setStatus(
          t("screenReaderTimeZoneChanged", {
            defaultValue: "Times are now shown in {city} time",
            city: getCityFromTimezoneId(id),
          }),
        );
      }}
    />
  );
  const timeFormatSwitcher = ballot.isDatePoll ? null : (
    <TimeFormatSwitcher
      onChange={(format) => {
        capture("poll_vote:time_format_change", { time_format: format });
        setStatus(
          format === "hours12"
            ? t("screenReaderTimeFormat12", {
                defaultValue: "Times are now shown in 12-hour format",
              })
            : t("screenReaderTimeFormat24", {
                defaultValue: "Times are now shown in 24-hour format",
              }),
        );
      }}
    />
  );
  const timeControls = timeFormatSwitcher ? (
    <BallotTimeControls
      timeZone={timeZoneNote}
      timeFormat={timeFormatSwitcher}
    />
  ) : null;

  return (
    <main
      ref={mainRef}
      id="main-content"
      tabIndex={-1}
      className={cn(
        "flex w-full flex-1 flex-col gap-3 lg:grid lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-1.5",
        // The card takes this width: the full one for the answers, and only what
        // the form or the thanks need after that. Its height is the screen's,
        // up to that width, and fixed so nothing inside resizes it: the
        // sidebar and the answers each scroll on their own. The 2px is the
        // card's border.
        "lg:flex-none",
        // While it resizes the answers take whatever the animated width leaves.
        "lg:data-resizing:grid-cols-[20rem_minmax(0,1fr)] xl:data-resizing:grid-cols-[24rem_minmax(0,1fr)]",
        compactCard
          ? "lg:h-[min(31rem,calc(100dvh_-_9.75rem_-_2px_-_var(--admin-bar,0px)))] lg:w-auto lg:grid-cols-[20rem_28rem] xl:grid-cols-[24rem_28rem]"
          : "lg:h-[min(calc(100dvh_-_9.75rem_-_2px_-_var(--admin-bar,0px)),min(100vw-2rem,64rem))] lg:w-[calc(100vw-2.75rem-2px)] lg:max-w-5xl lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]",
      )}
    >
      <div
        ref={sidebarRef}
        // A panel that scrolls has to be reachable from the keyboard.
        {...(sidebarScrolls
          ? {
              tabIndex: 0,
              role: "group",
              "aria-label": t("screenReaderDetailsHeading", {
                defaultValue: "Poll details",
              }),
            }
          : {})}
        className={cn(
          "flex flex-col gap-6 rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-ring lg:relative lg:min-h-0 lg:overflow-y-auto lg:p-6",
          pauseScrollWhileResizingClassName,
          panelScrollbarClassName,
          stepMoving && "lg:overflow-y-hidden",
          // Below lg the rest would push the card or the thanks below the fold, so
          // only the title or the branding stays there. From lg all of it stays
          // beside every step.
          !lockup && stepMotion,
          "lg:animate-none",
        )}
      >
        <div>
          {lockup ?? (
            <h1 className="text-balance font-inter-display font-medium text-2xl tracking-[-0.01em]">
              {poll.title}
            </h1>
          )}
          {/* From lg it stays beside every step. Below lg it goes with the rest
                of the details, so the form or the thanks starts the page. */}
          <div className={cn(compactOnPhone && "max-lg:hidden")}>
            {description}
          </div>
        </div>

        {/* The facts of the time being answered stay with the title while
            the details are filled in; the thanks has its own. */}
        <div
          className={cn(
            "text-sm has-[dl:empty]:hidden",
            showThanks && "max-lg:hidden",
          )}
        >
          <h2 className="sr-only">
            <Trans
              ns="invite"
              i18nKey="screenReaderDetailsHeading"
              defaults="Poll details"
            />
          </h2>
          {/* Read in document order; `order` only arranges them on screen. */}
          <dl className="flex flex-col gap-2.5 empty:hidden">{eventFacts}</dl>
        </div>

        {/* A visual key for the icon-only answers; the picker names them itself. */}
        {/* Only beside the options it is a key to. */}
        {ballot.canRespond && !showThanks ? (
          <div
            aria-hidden="true"
            className={cn(compactOnPhone && "max-lg:hidden")}
          >
            <BallotResponseOptions
              allowTentativeVotes={ballot.allowTentativeVotes}
            />
          </div>
        ) : null}
        {poll.user ? (
          <div className={cn("text-sm", compactOnPhone && "max-lg:hidden")}>
            <h2 className="font-normal text-muted-foreground">
              <Trans
                ns="invite"
                i18nKey="eventHeaderOrganizer"
                defaults="Organizer"
              />
            </h2>
            {/* Flush with the heading; the name starts where the fact labels do. */}
            <div className="mt-1 flex items-center gap-1">
              <span aria-hidden="true" className="flex shrink-0">
                <OptimizedAvatarImage
                  size="sm"
                  className="size-5"
                  src={poll.user.image ?? undefined}
                  name={poll.user.name}
                />
              </span>
              <span className="min-w-0 truncate">{poll.user.name}</span>
            </div>
          </div>
        ) : null}
        {sidebarFooter ? (
          <div
            className={cn(
              "-mx-6 mt-auto -mb-6 flex justify-center px-6 py-4 max-lg:hidden",
            )}
          >
            {sidebarFooter}
          </div>
        ) : null}
      </div>

      {/* The status and the answers are cards of their own: below the details
          on a phone, beside them from lg. */}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-3 lg:col-start-2 lg:min-h-0 lg:gap-1.5",
          showThanks && "max-lg:flex-1",
        )}
      >
        {hasBar ? (
          <section
            data-invite-status={barState}
            aria-label={t("voteStatusLabel", { defaultValue: "Status" })}
            // Pinned on a phone, where the page scrolls; the panel scrolls from lg.
            className={cn(
              "sticky top-1.5 z-30 flex min-h-13 shrink-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 text-sm lg:static lg:px-6",
              // A note grows the bar, and the delete button stays by the name.
              barNote && "items-start py-2",
            )}
          >
            {(barState === "saved" || barState === "unsaved") && active ? (
              <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
                <span aria-hidden="true" className="flex shrink-0">
                  <OptimizedAvatarImage size="sm" name={active.name} />
                </span>
                <div className="flex min-w-0 items-center gap-2">
                  {/* Takes focus when changes are saved, and says so. */}
                  <p
                    ref={barTextRef}
                    tabIndex={-1}
                    className="min-w-0 truncate font-medium outline-none"
                  >
                    {notice === "changes" ? (
                      <span className="sr-only">
                        <Trans
                          ns="invite"
                          i18nKey="voteNoticeChangesSaved"
                          defaults="Changes saved"
                        />{" "}
                      </span>
                    ) : null}
                    {active.name}
                  </p>
                  <Button
                    aria-label={t("screenReaderChangeName", {
                      defaultValue: "Change name",
                    })}
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground"
                    onClick={() => {
                      capture("poll_vote:change_name_click");
                      setDetailsError(null);
                      detailsDialog.trigger();
                    }}
                  >
                    <PencilIcon />
                  </Button>
                </div>
                {/* Under the name, past the avatar, as the organizer sees it.
                    Expanded, a long note scrolls within a quarter of the screen,
                    so the answers keep most of the card. */}
                {barNote ? (
                  <div className="col-start-2 [--chat-bubble-max-height:25svh]">
                    {/* Keyed by response, so another one is measured and collapsed afresh. */}
                    <ChatBubble key={active.id}>{barNote}</ChatBubble>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2.5">
                <barIcon.Icon
                  aria-hidden="true"
                  className={cn("size-5 shrink-0", barIcon.className)}
                />
                {/* Takes focus when changes are saved: it is where that is said. */}
                <p
                  ref={barTextRef}
                  tabIndex={-1}
                  className="min-w-0 truncate font-medium outline-none"
                >
                  {barState === "passed" ? (
                    <Trans
                      ns="invite"
                      i18nKey="voteStatusPassed"
                      defaults="All times are in the past"
                    />
                  ) : barState === "scheduled" ? (
                    poll.event ? (
                      <PollTimesScope>
                        <Trans
                          ns="invite"
                          i18nKey="voteStatusScheduledFor"
                          defaults="Scheduled for <date></date>"
                          components={{
                            date: (
                              <EventDate
                                value={poll.event.start}
                                allDay={poll.event.duration === 0}
                                timeZone={eventTimeZone}
                                preset="weekdayMonthDay"
                              />
                            ),
                          }}
                        />
                      </PollTimesScope>
                    ) : (
                      <Trans
                        ns="invite"
                        i18nKey="pollStatusScheduled"
                        defaults="Scheduled"
                      />
                    )
                  ) : barState === "canceled" ? (
                    <Trans
                      ns="invite"
                      i18nKey="voteStatusCanceled"
                      defaults="This poll was canceled"
                    />
                  ) : active ? (
                    <Trans
                      ns="invite"
                      i18nKey="voteStatusClosedResponded"
                      defaults="Closed. You responded as {name}"
                      values={{ name: active.name }}
                    />
                  ) : (
                    <Trans
                      ns="invite"
                      i18nKey="voteStatusClosed"
                      defaults="This poll is closed"
                    />
                  )}
                </p>
              </div>
            )}
            {(barState === "saved" || barState === "unsaved") && active ? (
              <Button
                aria-label={t("screenReaderDeleteResponse", {
                  defaultValue: "Delete response",
                })}
                variant="ghost"
                size="icon"
                className="-me-2 shrink-0 text-muted-foreground"
                onClick={() => {
                  capture("poll_vote:delete_response_click");
                  setDeleteError(null);
                  deleteDialog.trigger();
                }}
              >
                <TrashIcon />
              </Button>
            ) : null}
            {barState === "passed" ? (
              <Button
                data-replay-unmask=""
                variant="ghost"
                size="sm"
                className="-me-2 shrink-0"
                aria-expanded={past.show}
                onClick={trackedPast.toggle}
              >
                {past.show ? (
                  <Trans
                    ns="invite"
                    i18nKey="ballotHidePastTimes"
                    defaults="Hide past times"
                  />
                ) : (
                  <Trans
                    ns="invite"
                    i18nKey="ballotShowPastTimes"
                    defaults="Show past times"
                  />
                )}
              </Button>
            ) : null}
          </section>
        ) : null}
        {/* The card, inset around the panel that scrolls in it so the
            scrollbar stops short of the rounded corners. */}
        <div
          className={cn(
            "flex min-w-0 flex-col rounded-xl border bg-card lg:min-h-0 lg:flex-1 lg:overflow-hidden lg:py-1.5",
            showThanks && "max-lg:flex-1",
          )}
        >
          <div
            ref={answersRef}
            data-invite-answers
            // Results may have nothing to tab to, and not every browser lets the
            // keyboard scroll a panel without a stop of its own.
            {...(answersScroll && !state.canChange
              ? {
                  tabIndex: 0,
                  role: "group",
                  "aria-label": t("voteResultsPanelLabel", {
                    defaultValue: "Results",
                  }),
                }
              : {})}
            className={cn(
              "mx-auto flex w-full min-w-0 flex-col focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 lg:relative lg:min-h-0 lg:overflow-y-auto lg:overscroll-none lg:px-6",
              pauseScrollWhileResizingClassName,
              panelScrollbarClassName,
              stepMoving && "lg:overflow-y-hidden",
              // The card's inset makes up the rest of the room above the answers.
              "max-lg:p-4 lg:flex-1",
              showThanks && "max-lg:flex-1",
              !showThanks && "lg:pt-4.5",
            )}
          >
            {/* Always in the page, so readers register it before it has anything to say. */}
            <output className="sr-only">{status}</output>

            {/* The times depend on the viewer's clock and zone, so they wait for the
              browser. The room they will take stops the card jumping when they land. */}
            {!past.ready ? (
              <output
                className="flex justify-center pt-8"
                style={{ minHeight: `${ballot.options.length * 3.5 + 4}rem` }}
              >
                <Spinner />
                <span className="sr-only">
                  <Trans
                    ns="invite"
                    i18nKey="screenReaderLoading"
                    defaults="Loading the options"
                  />
                </span>
              </output>
            ) : showThanks && active ? (
              <section
                aria-labelledby="thanks-heading"
                className="flex flex-1 flex-col items-center justify-center py-8 text-center"
              >
                <SuccessCheck state="in">
                  <SuccessCheckIcon />
                </SuccessCheck>
                <h2
                  id="thanks-heading"
                  ref={thanksHeadingRef}
                  tabIndex={-1}
                  className="mt-4 text-balance font-semibold text-lg tracking-tight outline-none"
                >
                  <Trans
                    ns="invite"
                    i18nKey="voteThanksTitle"
                    defaults="Thanks, {name}"
                    values={{ name: active.name }}
                  />
                </h2>
                <p className="mt-1 max-w-xs text-pretty text-muted-foreground text-sm">
                  <Trans
                    ns="invite"
                    i18nKey="voteThanksBody"
                    defaults="Your response has been saved. The organizer can now see your availability."
                  />
                </p>
                <Button
                  data-replay-unmask=""
                  type="button"
                  className="mt-6"
                  onClick={() => {
                    capture("poll_vote:view_response_click");
                    // So the card grows back to the answers rather than jumping.
                    cardBefore.current =
                      mainRef.current?.getBoundingClientRect() ?? null;
                    setJustSaved(null);
                    // The button is gone with the thanks, so focus goes to the form.
                    requestAnimationFrame(() =>
                      formHeadingRef.current?.focus({ preventScroll: true }),
                    );
                  }}
                >
                  <Trans
                    ns="invite"
                    i18nKey="voteThanksBack"
                    defaults="View or change response"
                  />
                </Button>
                {showCreatePollPrompt ? (
                  <div className="mt-8 flex flex-col items-center">
                    <p className="text-muted-foreground text-sm">
                      <Trans
                        ns="invite"
                        i18nKey="newParticipantDialogCreatePollPrompt"
                        defaults="Need to schedule something yourself?"
                      />
                    </p>
                    <Link
                      href="/new"
                      className={buttonVariants({ variant: "link" })}
                      onClick={() => {
                        posthog?.capture(
                          "invite_confirmation:create_poll_link_click",
                          {
                            pollId: poll.id,
                            spaceId: poll.spaceId,
                            tier: poll.space?.tier,
                            $groups: {
                              poll: poll.id,
                              ...(poll.spaceId ? { space: poll.spaceId } : {}),
                            },
                          },
                        );
                      }}
                    >
                      <Trans
                        ns="invite"
                        i18nKey="newParticipantDialogCreatePoll"
                        defaults="Create your own poll"
                      />
                    </Link>
                  </div>
                ) : null}
              </section>
            ) : !state.canChange ? (
              <section
                aria-labelledby="result-heading"
                className={cn(
                  "flex flex-col lg:flex-1",
                  // The footer leaves room after the options; without it they
                  // need their own.
                  !(poll.status === "scheduled" && poll.event) && "pb-6",
                )}
              >
                {/* The status bar says where the poll stands; this names the section. */}
                <h2 id="result-heading" tabIndex={-1} className="sr-only">
                  <Trans
                    ns="invite"
                    i18nKey="voteResultsPanelLabel"
                    defaults="Results"
                  />
                </h2>
                {poll.status === "scheduled" &&
                poll.event &&
                !chosenOptionId ? (
                  <PollTimesScope>
                    <p className="mb-5 flex flex-wrap gap-x-2 font-medium text-sm">
                      <EventDate
                        value={poll.event.start}
                        allDay={poll.event.duration === 0}
                        timeZone={eventTimeZone}
                        preset="dateFull"
                      />
                      <EventTimeRange
                        start={poll.event.start}
                        end={
                          new Date(
                            poll.event.start.getTime() +
                              poll.event.duration * 60_000,
                          )
                        }
                        allDay={poll.event.duration === 0}
                        timeZone={eventTimeZone}
                        showTimeZone
                      />
                    </p>
                  </PollTimesScope>
                ) : null}
                {timeControls}
                <div className="mt-5 flex flex-col gap-4">
                  {renderGroups((group, index) => {
                    const first = optionsById.get(group.optionIds[0] ?? "");
                    return (
                      <section
                        key={`${group.key}:${index}`}
                        className="flex flex-col gap-1.5"
                      >
                        <h3 className="font-normal text-sm">
                          <BallotTimeText
                            value={dayHeading(first, group.key)}
                            changedAt={timesChangedAt}
                          />
                        </h3>
                        <ul className="flex flex-col gap-1.5">
                          {group.optionIds.map((optionId) => {
                            const option = optionsById.get(optionId);
                            if (!option) return null;
                            const vote = state.answers[optionId];
                            return (
                              <BallotBarOption
                                key={optionId}
                                label={rowTimeLabel(option)}
                                timesChangedAt={timesChangedAt}
                                fullLabel={optionLabel(option)}
                                vote={vote}
                                canVote={false}
                                compact={true}
                                showMark={Boolean(active)}
                                chosen={optionId === chosenOptionId}
                                isPast={false}
                                onCycle={() => {}}
                                count={
                                  ballot.tallies
                                    ? availableCount({
                                        tallies: ballot.tallies,
                                        votes:
                                          ballot.tallies.votes[optionId] ?? [],
                                        activeResponseId:
                                          state.activeResponseId,
                                        liveVote: vote,
                                      })
                                    : undefined
                                }
                                total={total}
                                breakdown={
                                  breakdownFloating === undefined
                                    ? undefined
                                    : { handle: breakdownHandle, optionId }
                                }
                              />
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
                {poll.status === "scheduled" && poll.event ? (
                  <div className="pointer-events-none sticky bottom-0 z-20 -mx-4 mt-3 max-lg:-mb-4 lg:-mx-6 lg:mt-auto [&_button]:pointer-events-auto">
                    <div className="flex justify-end pt-6 pb-4 max-lg:px-4 lg:bg-linear-to-t lg:from-0% lg:from-card lg:to-transparent lg:px-6 lg:pt-9 lg:pb-6">
                      <AddToCalendarButton
                        eventId={poll.event.id}
                        align="end"
                        className="max-lg:flex-1"
                      />
                    </div>
                  </div>
                ) : null}
              </section>
            ) : (
              <form
                id="ballot-form"
                noValidate
                onSubmit={submit}
                onAnimationEnd={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (stepExit) finishStepExit(stepExit);
                  else setStepEntering(false);
                }}
                aria-labelledby={
                  onDetailsStep ? "details-heading" : "form-heading"
                }
                className={cn(
                  "flex flex-col lg:flex-1",
                  stepMotion,
                  onDetailsStep && "mx-auto w-full max-w-lg max-lg:mb-6",
                )}
              >
                {/* Kept mounted but hidden, so going back loses nothing either way. */}
                <div
                  hidden={onDetailsStep}
                  // The first visible element after the screen reader copy starts the section.
                  className={cn(
                    onDetailsStep
                      ? "hidden"
                      : // Grows so the footer after it sits at the foot of the card.
                        "flex flex-col lg:flex-1 [&>#availability+*]:mt-0",
                    // The footer leaves room after the options; without it they
                    // need their own, or the last one sits on the panel's edge.
                    !showFooter && "pb-6",
                  )}
                >
                  {/* Names the form and takes focus, for screen readers only. */}
                  <h2
                    id="form-heading"
                    ref={formHeadingRef}
                    tabIndex={-1}
                    className="sr-only"
                  >
                    {isNew ? (
                      <Trans
                        ns="invite"
                        i18nKey="screenReaderStep"
                        defaults="Step {step} of 2: "
                        values={{ step: 1 }}
                      />
                    ) : null}
                    <Trans
                      ns="invite"
                      i18nKey="screenReaderFormHeading"
                      defaults="When can you make it?"
                    />
                  </h2>
                  <p id="availability" className="sr-only">
                    <Trans
                      ns="invite"
                      i18nKey="screenReaderBallotInstructions"
                      defaults="{count, plural, one {There is # option.} other {There are # options.}} Each one is a group named by its date and time, with a button that says your answer. Press it to choose an answer from a menu. Use the up and down arrow keys to move between options. Anything you leave unanswered is saved as no."
                      values={{ count: votable.length }}
                    />
                  </p>
                  {timeControls}
                  {/* Ways to answer several options at once, ahead of them.
                  The shortcuts are for a first pass: a saved response is changed
                  a row at a time, not overwritten whole. */}
                  {showShortcuts ? (
                    // A named group, so a screen reader says what the pair is
                    // for. Each button stays its own tab stop: two controls are
                    // too few for a toolbar's arrow keys. The shortcuts leave
                    // past times alone, so the name says so when there are any.
                    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields, and these are buttons
                    <div
                      role="group"
                      aria-label={
                        past.ids.size > 0
                          ? t("screenReaderMarkAllUpcomingGroup", {
                              defaultValue: "Answer every upcoming option",
                            })
                          : t("screenReaderMarkAllGroup", {
                              defaultValue: "Answer every option",
                            })
                      }
                      className="mt-4 flex flex-wrap gap-2"
                    >
                      <Button
                        data-replay-unmask=""
                        type="button"
                        variant="ghost"
                        className={cn(ballotToggleClassName, shortcutClassName)}
                        aria-pressed={shortcutOn("yes")}
                        disabled={shortcutIdle("yes")}
                        focusableWhenDisabled={true}
                        onClick={() => markAll("yes")}
                      >
                        <Trans
                          ns="invite"
                          i18nKey="screenReaderMarkAllYes"
                          defaults="Yes to all"
                        />
                      </Button>
                      <Button
                        data-replay-unmask=""
                        type="button"
                        variant="ghost"
                        className={cn(ballotToggleClassName, shortcutClassName)}
                        aria-pressed={shortcutOn("no")}
                        disabled={shortcutIdle("no")}
                        focusableWhenDisabled={true}
                        onClick={() => markAll("no")}
                      >
                        <Trans
                          ns="invite"
                          i18nKey="screenReaderMarkAllNo"
                          defaults="No to all"
                        />
                      </Button>
                    </div>
                  ) : null}

                  <div data-ballot-rows className="mt-5 flex flex-col gap-4">
                    {renderGroups((group, index) => {
                      const first = optionsById.get(group.optionIds[0] ?? "");
                      return (
                        <section
                          key={`${group.key}:${index}`}
                          className="flex flex-col gap-1.5"
                        >
                          <h3 className="font-normal text-sm">
                            <BallotTimeText
                              value={dayHeading(first, group.key)}
                              changedAt={timesChangedAt}
                            />
                          </h3>
                          {group.optionIds.map((optionId) => {
                            const option = optionsById.get(optionId);
                            if (!option) return null;
                            // Past times stay open to change, so a response
                            // can be corrected after the fact.
                            const isPast = past.ids.has(optionId);
                            const timeLabel = rowTimeLabel(option);
                            return (
                              <BallotVoteRow
                                key={optionId}
                                option={option}
                                vote={state.answers[optionId]}
                                allowTentativeVotes={ballot.allowTentativeVotes}
                                legend={
                                  isPast
                                    ? t("screenReaderPastOption", {
                                        defaultValue:
                                          "{option} (already passed)",
                                        option: optionLabel(option),
                                      })
                                    : optionLabel(option)
                                }
                                label={
                                  typeof timeLabel === "string"
                                    ? timeLabel
                                    : "start" in timeLabel
                                      ? timeLabel.start
                                      : timeLabel.day
                                }
                                weekday={
                                  typeof timeLabel === "object" &&
                                  "weekday" in timeLabel
                                    ? timeLabel.weekday
                                    : undefined
                                }
                                end={
                                  typeof timeLabel === "object" &&
                                  "end" in timeLabel
                                    ? timeLabel.end
                                    : undefined
                                }
                                timesChangedAt={timesChangedAt}
                                total={total}
                                tallies={ballot.tallies}
                                activeResponseId={state.activeResponseId}
                                breakdownHandle={
                                  breakdownFloating === undefined
                                    ? undefined
                                    : breakdownHandle
                                }
                                pickerHandle={pickerHandle}
                                tabStop={optionId === tabStopId}
                                onFocusRow={setFocusedRowId}
                                onVote={onVote}
                              />
                            );
                          })}
                        </section>
                      );
                    })}
                  </div>
                  <BallotVotePickerMenu handle={pickerHandle} onPick={onPick} />
                </div>

                {isNew ? (
                  <section
                    aria-labelledby="details-heading"
                    hidden={!onDetailsStep}
                    className={cn(
                      "flex-col gap-4 text-sm",
                      onDetailsStep ? "flex" : "hidden",
                    )}
                  >
                    <h2
                      id="details-heading"
                      ref={detailsHeadingRef}
                      tabIndex={-1}
                      className="sr-only"
                    >
                      <Trans
                        ns="invite"
                        i18nKey="screenReaderStep"
                        defaults="Step {step} of 2: "
                        values={{ step: 2 }}
                      />
                      <Trans
                        ns="invite"
                        i18nKey="whoAreYou"
                        defaults="Who are you?"
                      />
                    </h2>
                    <div className="flex flex-col gap-1.5">
                      <label
                        data-replay-unmask=""
                        htmlFor="name"
                        className="font-medium"
                      >
                        <Trans ns="invite" i18nKey="name" defaults="Name" />
                      </label>
                      <Input
                        id="name"
                        name="name"
                        required
                        maxLength={100}
                        autoComplete="name"
                        {...passwordManagerIgnoreProps}
                        defaultValue={defaultName}
                        className="scroll-mt-6"
                        aria-invalid={errorFor("name") ? true : undefined}
                        // Focus can land here, past the heading, so it names the step too.
                        aria-describedby={
                          errorFor("name")
                            ? "details-heading name-error"
                            : "details-heading"
                        }
                      />
                      {errorFor("name") ? (
                        <span
                          id="name-error"
                          className="text-rose-700 dark:text-rose-400"
                        >
                          {errorFor("name")?.message}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label
                        data-replay-unmask=""
                        htmlFor="email"
                        className="font-medium"
                      >
                        <Trans ns="invite" i18nKey="email" defaults="Email" />
                        {ballot.requireParticipantEmail ? null : (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            <Trans
                              ns="invite"
                              i18nKey="optional"
                              defaults="(optional)"
                            />
                          </span>
                        )}
                      </label>
                      <InputGroup className={fieldGroupClassName}>
                        <InputGroupInput
                          id="email"
                          name="email"
                          type="email"
                          required={ballot.requireParticipantEmail}
                          autoComplete="email"
                          {...passwordManagerIgnoreProps}
                          defaultValue={defaultEmail}
                          className="scroll-mt-6"
                          aria-invalid={errorFor("email") ? true : undefined}
                          aria-describedby={
                            errorFor("email")
                              ? "email-error email-help"
                              : "email-help"
                          }
                        />
                        <InputGroupAddon
                          align="inline-end"
                          className={fieldAddonClassName}
                        >
                          <Popover
                            onOpenChange={(open) => {
                              if (open) capture("poll_vote:email_why_open");
                            }}
                          >
                            <PopoverTrigger
                              render={
                                <InputGroupButton
                                  size="icon-xs"
                                  className={fieldIconButtonClassName}
                                  aria-label={t(
                                    "newParticipantFormEmailWhyLabel",
                                    {
                                      defaultValue: "Why we ask for your email",
                                    },
                                  )}
                                />
                              }
                            >
                              <CircleHelpIcon aria-hidden="true" />
                            </PopoverTrigger>
                            <PopoverContent align="end" className="text-xs">
                              <p className="font-medium">
                                <Trans
                                  ns="invite"
                                  i18nKey="newParticipantFormEmailWhy"
                                  defaults="Why?"
                                />
                              </p>
                              {emailBenefits}
                            </PopoverContent>
                          </Popover>
                        </InputGroupAddon>
                      </InputGroup>
                      {errorFor("email") ? (
                        <span
                          id="email-error"
                          className="text-rose-700 dark:text-rose-400"
                        >
                          {errorFor("email")?.message}
                        </span>
                      ) : null}
                      {/* Still the field's description, so a screen reader hears it on arrival. */}
                      <div id="email-help" className="sr-only">
                        {emailBenefits}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <h3 className="font-medium">
                        <Trans
                          ns="invite"
                          i18nKey="response"
                          defaults="Response"
                        />
                      </h3>
                      <InputGroup
                        className={cn(
                          fieldGroupClassName,
                          "h-auto items-start",
                        )}
                      >
                        <VoteSummary
                          className="flex-1 border-0 bg-transparent dark:bg-transparent"
                          votes={votable.map(
                            (option) => state.answers[option.id] ?? "no",
                          )}
                        />
                        <InputGroupAddon
                          align="inline-end"
                          className={fieldAddonClassName}
                        >
                          <InputGroupButton
                            size="icon-xs"
                            className={fieldIconButtonClassName}
                            aria-label={t("screenReaderChangeResponse", {
                              defaultValue: "Change your response",
                            })}
                            onClick={backToAvailability}
                          >
                            <PencilIcon aria-hidden="true" />
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                    </div>
                    {showNote ? (
                      <div className="flex flex-col gap-1.5">
                        <label
                          data-replay-unmask=""
                          htmlFor="note"
                          className="font-medium"
                        >
                          <Trans ns="invite" i18nKey="note" defaults="Note" />
                        </label>
                        <InputGroup
                          className={cn(fieldGroupClassName, "items-start")}
                        >
                          <InputGroupTextarea
                            id="note"
                            aria-describedby="note-help"
                            autoFocus
                            name="note"
                            maxLength={MAX_RESPONSE_NOTE_LENGTH}
                            {...passwordManagerIgnoreProps}
                          />
                          <InputGroupAddon
                            align="inline-end"
                            className={fieldAddonClassName}
                          >
                            <InputGroupButton
                              size="icon-xs"
                              className={fieldIconButtonClassName}
                              aria-label={t("screenReaderRemoveNote", {
                                defaultValue: "Remove note",
                              })}
                              onClick={() => {
                                capture("poll_vote:note_remove");
                                // The button that was pressed is gone, so focus
                                // goes to the one that replaced it.
                                flushSync(() => setShowNote(false));
                                document.getElementById("add-note")?.focus();
                              }}
                            >
                              <TrashIcon aria-hidden="true" />
                            </InputGroupButton>
                          </InputGroupAddon>
                        </InputGroup>
                        <span id="note-help" className="text-muted-foreground">
                          <Trans
                            ns="invite"
                            i18nKey="screenReaderNoteHint"
                            defaults="Only the organizer will see this"
                          />
                        </span>
                      </div>
                    ) : (
                      <Button
                        data-replay-unmask=""
                        id="add-note"
                        type="button"
                        className="self-start"
                        onClick={() => {
                          capture("poll_vote:note_add");
                          setShowNote(true);
                        }}
                      >
                        <PlusIcon aria-hidden="true" data-icon="inline-start" />
                        <Trans
                          ns="invite"
                          i18nKey="newParticipantFormAddNote"
                          defaults="Add a note"
                        />
                      </Button>
                    )}
                  </section>
                ) : null}

                {/* With every time passed there is nothing to submit; the status card
                    says so and opens the past times. */}
                {isNew && votable.length === 0 ? null : showFooter ? (
                  // For a saved response this is only here once there is something
                  // to save, or to say it was saved.
                  <div
                    className={cn(
                      // The fade lets clicks through to the content beneath it.
                      "pointer-events-none [&_[data-slot=alert]]:pointer-events-auto [&_button]:pointer-events-auto",
                      onDetailsStep
                        ? // The card fits an empty note, so a long one can push this past its foot.
                          "lg:sticky lg:bottom-0 lg:z-20 lg:mt-auto"
                        : "sticky bottom-0 z-20 -mx-4 mt-3 max-lg:-mb-4 lg:-mx-6 lg:mt-9",
                      // The rise starts below the foot of the panel, which would
                      // otherwise flash a scrollbar while it plays.
                      !isNew && "overflow-y-clip",
                    )}
                  >
                    <div
                      className={cn(
                        "flex flex-col gap-3",
                        onDetailsStep
                          ? "pt-6 lg:bg-linear-to-t lg:from-0% lg:from-card lg:to-transparent lg:pt-6 lg:pb-6"
                          : "bg-linear-to-t from-0% from-card to-transparent pt-6 pb-4 max-lg:px-4 lg:px-6 lg:pt-0 lg:pb-6",
                        // For a saved response it arrives with the first change, so it
                        // rises into place rather than popping in.
                        !isNew &&
                          "fade-in motion-safe:slide-in-from-bottom-4 animate-in duration-200 ease-out-ui",
                      )}
                    >
                      {/* Above the button that raised it, across the bar, for what
                        has no field of its own. */}
                      {saveError ||
                      (errorFor("votes") && answeredCount === 0) ? (
                        // biome-ignore lint/a11y/useValidAriaRole: focus moves here and reads it out, so it drops the alert's live region
                        <Alert
                          ref={formMessageRef}
                          role={undefined}
                          tabIndex={-1}
                          variant="error"
                          className="outline-none backdrop-blur-md"
                        >
                          <CircleAlertIcon aria-hidden="true" />
                          <AlertDescription>
                            {saveError ?? errorFor("votes")?.message}
                          </AlertDescription>
                        </Alert>
                      ) : null}
                      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
                        <div
                          className={cn(
                            "flex flex-wrap gap-2 lg:ml-auto lg:flex-nowrap lg:items-center lg:justify-end",
                            onDetailsStep && "justify-end",
                          )}
                        >
                          {onDetailsStep ? (
                            <Button
                              data-replay-unmask=""
                              type="button"
                              variant="ghost"
                              onClick={backToAvailability}
                            >
                              <Trans
                                ns="invite"
                                i18nKey="back"
                                defaults="Back"
                              />
                            </Button>
                          ) : null}
                          {!isNew && hasChanges ? (
                            <Button
                              data-replay-unmask=""
                              type="button"
                              variant="ghost"
                              className={`${ballotBarButtonClassName} lg:h-9 lg:rounded-control`}
                              aria-disabled={pending || undefined}
                              onClick={() => {
                                if (!pending) discardChanges();
                              }}
                            >
                              <Trans
                                ns="invite"
                                i18nKey="discard"
                                defaults="Discard"
                              />
                            </Button>
                          ) : null}
                          {isNew || hasChanges ? (
                            <Button
                              data-replay-unmask=""
                              type="submit"
                              variant="primary"
                              className={cn(
                                onDetailsStep
                                  ? undefined
                                  : `${ballotBarButtonClassName} flex-1 max-lg:shadow-[0_4px_24px_rgb(0_0_0/0.3)] lg:h-9 lg:flex-none lg:rounded-control max-lg:dark:shadow-[0_4px_24px_rgb(0_0_0/0.8)]`,
                              )}
                              aria-disabled={pending || undefined}
                            >
                              {isNew && !onDetailsStep ? (
                                <Trans
                                  ns="invite"
                                  i18nKey="continue"
                                  defaults="Continue"
                                />
                              ) : pending ? (
                                <Trans
                                  ns="invite"
                                  i18nKey="screenReaderSaving"
                                  defaults="Saving"
                                />
                              ) : isNew ? (
                                <Trans
                                  ns="invite"
                                  i18nKey="screenReaderConfirm"
                                  defaults="Confirm"
                                />
                              ) : (
                                <Trans
                                  ns="invite"
                                  i18nKey="screenReaderSaveChanges"
                                  defaults="Save changes"
                                />
                              )}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
                {/* After the pinned bar rather than in it, so it only shows once
                  the options have been read and never sits over them. Below
                  lg the bar's negative margin pulls it up to the button; from
                  lg its own pulls it onto the button's row, opposite it. */}
                {showEditLinkRequest ? (
                  <RequestEditLink
                    pollId={ballot.pollId}
                    className="pt-6 text-center lg:relative lg:z-30 lg:-mt-13 lg:self-start lg:pt-0 lg:pb-8"
                  />
                ) : null}
              </form>
            )}
            {responseDialogs}
            {ballot.tallies && breakdownFloating !== undefined ? (
              <BallotBreakdownPopover handle={breakdownHandle}>
                {(optionId) => {
                  const option = optionsById.get(optionId);
                  if (!option || !ballot.tallies) return null;
                  return (
                    <BallotOptionBreakdown
                      option={option}
                      floating={breakdownFloating}
                      tallies={ballot.tallies}
                      votes={ballot.tallies.votes[optionId] ?? []}
                      activeResponseId={state.activeResponseId}
                      liveVote={state.answers[optionId]}
                    />
                  );
                }}
              </BallotBreakdownPopover>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
