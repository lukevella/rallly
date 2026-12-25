"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Alert, AlertDescription } from "@rallly/ui/alert";
import { Checkbox } from "@rallly/ui/checkbox";
import { Label } from "@rallly/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import {
  AlertTriangleIcon,
  CalendarIcon,
  ClockIcon,
  MapPinIcon,
  VideoIcon,
} from "lucide-react";
import React from "react";
import {
  DataListCell,
  DataListRoot,
  DataListRow,
} from "@/components/data-list";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { ConferencingProviderIcon } from "@/features/conferencing/components/conferencing-provider-icon";
import { conferencingProviderLabels } from "@/features/conferencing/utils";
import {
  useParticipants,
  usePoll,
  usePollEventTimeZone,
  usePollTimeZone,
} from "@/features/poll/client";
import VoteIcon from "@/features/poll/components/vote-icon";
import type { VoteType } from "@/features/poll/constants";
import { VOTE_TYPES } from "@/features/poll/constants";
import type { PollParticipant } from "@/features/poll/types";
import type { OptionVotes } from "@/features/poll/utils";
import { pollEventProperties } from "@/features/poll/utils";
import {
  EventDate,
  EventTimeRange,
} from "@/features/scheduled-event/components/event-date-time";
import { Trans, useTranslation } from "@/i18n/client";

export type RankedOption = {
  id: string;
  startTime: Date;
  duration: number;
  votes: OptionVotes;
};

function PickedDate({
  option,
  showDate = true,
}: {
  option: RankedOption;
  /** Off where the date is already said, leaving just the time. */
  showDate?: boolean;
}) {
  const eventTimeZone = usePollEventTimeZone();
  const { timeZone: pollTimeZone, floating } = usePollTimeZone();
  const allDay = option.duration === 0;
  // With the date said elsewhere, an all-day date still says so here, where
  // a timed one shows its hours.
  if (!showDate && allDay) {
    return (
      <div className="flex items-start gap-3">
        <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="text-sm leading-5">
          <Trans i18nKey="allDay" defaults="All day" />
        </div>
      </div>
    );
  }
  // Fixed instants render in the zone shown; floating times have none.
  const cityTimeZone = !allDay && !floating ? pollTimeZone : undefined;
  return (
    <div className="flex items-start gap-3">
      {/* The icon centers on the first line, not the block. */}
      {showDate ? (
        <CalendarIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <div className="min-w-0">
        {showDate ? (
          <div className="text-sm leading-5">
            <EventDate
              value={option.startTime}
              allDay={allDay}
              timeZone={eventTimeZone}
              preset="dateFull"
            />
          </div>
        ) : null}
        <div
          className={
            showDate ? "text-muted-foreground text-sm" : "text-sm leading-5"
          }
        >
          <EventTimeRange
            start={option.startTime}
            end={
              new Date(option.startTime.getTime() + option.duration * 60_000)
            }
            allDay={allDay}
            timeZone={eventTimeZone}
          />
          {cityTimeZone ? (
            <>
              {" ("}
              <Trans
                i18nKey="cityTime"
                defaults="{city} time"
                values={{ city: getCityFromTimezoneId(cityTimeZone) }}
              />
              {")"}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ParticipantCell({ participant }: { participant: PollParticipant }) {
  return (
    <Label
      htmlFor={`notify-${participant.id}`}
      className="flex min-w-0 items-center gap-3 after:absolute after:inset-0 after:rounded-lg"
    >
      <OptimizedAvatarImage
        size="sm"
        name={participant.name}
        src={participant.image ?? undefined}
        className="shrink-0"
      />
      <span className="truncate text-sm">{participant.name}</span>
    </Label>
  );
}

function voteFor(participant: PollParticipant, optionId: string) {
  return participant.votes.find((vote) => vote.optionId === optionId)?.type;
}

// Yes first, then if need be, then no, then people who didn't vote.
function voteRank(vote: VoteType | undefined) {
  return vote ? VOTE_TYPES.indexOf(vote) : VOTE_TYPES.length;
}

function toggleIds({
  selectedIds,
  ids,
  checked,
}: {
  selectedIds: Set<string>;
  ids: string[];
  checked: boolean;
}) {
  const next = new Set(selectedIds);
  for (const id of ids) {
    if (checked) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

function VoteShortcut({
  voteType,
  ids,
  selectedIds,
  onChange,
}: {
  voteType: VoteType;
  ids: string[];
  selectedIds: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const { t } = useTranslation();
  const poll = usePoll();
  const pressed = ids.every((id) => selectedIds.has(id));
  const label = {
    yes: t("notifySelectYes", {
      defaultValue: "Select everyone who voted yes",
    }),
    ifNeedBe: t("notifySelectIfNeedBe", {
      defaultValue: "Select everyone who voted if need be",
    }),
    no: t("notifySelectNo", { defaultValue: "Select everyone who voted no" }),
  }[voteType];
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      className="inline-flex h-7 items-center gap-1.5 rounded-control-sm border border-input border-dashed pr-3 pl-2 text-muted-foreground text-sm outline-none transition-colors hover:border-solid hover:bg-foreground/3 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:border-foreground/15 aria-pressed:border-solid aria-pressed:bg-foreground/6 aria-pressed:text-foreground aria-pressed:hover:border-foreground/25 aria-pressed:hover:bg-foreground/10"
      onClick={() => {
        posthog?.capture("poll_finalize:vote_shortcut_click", {
          vote_type: voteType === "ifNeedBe" ? "if_need_be" : voteType,
          selected: !pressed,
          count: ids.length,
          ...pollEventProperties({ pollId: poll.id, spaceId: poll.spaceId }),
        });
        onChange(toggleIds({ selectedIds, ids, checked: !pressed }));
      }}
    >
      <VoteIcon type={voteType} />
      <span className="tabular-nums">{ids.length}</span>
    </button>
  );
}

/** Who to email the final date: participants with an email, by vote. */
export function NotifyStep({
  optionId,
  selectedIds,
  onChange,
  compact = false,
}: {
  optionId: string;
  selectedIds: Set<string>;
  onChange: (next: Set<string>) => void;
  /** Tighter side insets, for narrower dialogs. */
  compact?: boolean;
}) {
  const poll = usePoll();
  const { participants } = useParticipants();
  const sortedParticipants = React.useMemo(
    () =>
      [...participants].sort(
        (a, b) =>
          voteRank(voteFor(a, optionId)) - voteRank(voteFor(b, optionId)),
      ),
    [participants, optionId],
  );
  const notifiableIds = React.useMemo(
    () => participants.filter((p) => p.email).map((p) => p.id),
    [participants],
  );
  const notifiableIdsByVote = React.useMemo(() => {
    const byVote: Record<VoteType, string[]> = {
      yes: [],
      ifNeedBe: [],
      no: [],
    };
    for (const participant of participants) {
      const vote = voteFor(participant, optionId);
      if (participant.email && vote) {
        byVote[vote].push(participant.id);
      }
    }
    return byVote;
  }, [participants, optionId]);
  const voteTypes = VOTE_TYPES.filter(
    (type) => notifiableIdsByVote[type].length > 0,
  );
  const allSelected =
    notifiableIds.length > 0 &&
    notifiableIds.every((id) => selectedIds.has(id));
  const someSelected = notifiableIds.some((id) => selectedIds.has(id));

  return (
    <div className="overflow-hidden rounded-xl border border-card-border bg-card">
      <div
        className={cn(
          "flex h-12 items-center gap-3 border-card-border border-b bg-muted/40 pr-3",
          compact ? "pl-5" : "pl-6",
        )}
      >
        <Checkbox
          id="notify-all"
          checked={allSelected}
          indeterminate={!allSelected && someSelected}
          disabled={notifiableIds.length === 0}
          onCheckedChange={(checked) => {
            posthog?.capture("poll_finalize:select_all_click", {
              selected: checked,
              ...pollEventProperties({
                pollId: poll.id,
                spaceId: poll.spaceId,
              }),
            });
            onChange(new Set(checked ? notifiableIds : []));
          }}
        />
        <Label htmlFor="notify-all" className="text-sm">
          <Trans
            i18nKey="notifySelectedCount"
            defaults="{count, plural, =0 {Select all} one {# selected} other {# selected}}"
            values={{
              count: notifiableIds.filter((id) => selectedIds.has(id)).length,
            }}
          />
        </Label>
        <div className="ml-auto flex items-center gap-1">
          {voteTypes.map((voteType) => (
            <VoteShortcut
              key={voteType}
              voteType={voteType}
              ids={notifiableIdsByVote[voteType]}
              selectedIds={selectedIds}
              onChange={onChange}
            />
          ))}
        </div>
      </div>
      <DataListRoot
        className={cn(
          "max-h-72 grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] overflow-y-auto",
          compact ? "px-1" : "px-2",
        )}
      >
        {sortedParticipants.map((participant) => (
          <DataListRow key={participant.id}>
            <DataListCell>
              <Checkbox
                id={`notify-${participant.id}`}
                className="relative z-10"
                checked={selectedIds.has(participant.id)}
                disabled={!participant.email}
                onCheckedChange={(checked) =>
                  onChange(
                    toggleIds({ selectedIds, ids: [participant.id], checked }),
                  )
                }
              />
            </DataListCell>
            <DataListCell>
              <ParticipantCell participant={participant} />
            </DataListCell>
            <DataListCell>
              <span className="truncate text-muted-foreground text-sm">
                {participant.email ?? (
                  <span className="pr-0.5 italic">
                    <Trans i18nKey="noEmail" defaults="No email" />
                  </span>
                )}
              </span>
            </DataListCell>
            <DataListCell>
              <VoteIcon type={voteFor(participant, optionId)} />
            </DataListCell>
          </DataListRow>
        ))}
      </DataListRoot>
    </div>
  );
}

export type NotifyMode = "all" | "selected" | "none";

/** The request a notify choice makes, and how many it emails today. */
export function useNotifyRequest({
  mode,
  selectedIds,
}: {
  mode: NotifyMode;
  selectedIds: Set<string>;
}) {
  const { participants } = useParticipants();
  const notifiableIds = participants.filter((p) => p.email).map((p) => p.id);
  if (mode === "all") {
    return { notify: { mode: "all" as const }, count: notifiableIds.length };
  }
  if (mode === "none") {
    return { notify: { mode: "none" as const }, count: 0 };
  }
  const participantIds = notifiableIds.filter((id) => selectedIds.has(id));
  return {
    notify: { mode: "selected" as const, participantIds },
    count: participantIds.length,
  };
}

/**
 * Who to email the final date, each choice a sentence of its own. The list
 * to pick from shows only for specific participants.
 */
export function NotifyField({
  optionId,
  mode,
  onModeChange,
  selectedIds,
  onSelectedIdsChange,
  compact = false,
}: {
  optionId: string;
  mode: NotifyMode;
  onModeChange: (mode: NotifyMode) => void;
  selectedIds: Set<string>;
  onSelectedIdsChange: (next: Set<string>) => void;
  /** Tighter side insets, for narrower dialogs. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const poll = usePoll();
  const { participants } = useParticipants();
  const withoutEmailCount = participants.filter((p) => !p.email).length;
  const items: Record<NotifyMode, React.ReactNode> = {
    all: (
      <Trans
        i18nKey="finalizeEmailAllParticipants"
        defaults="Email all participants"
      />
    ),
    selected: (
      <Trans
        i18nKey="finalizeEmailSpecificParticipants"
        defaults="Email specific participants…"
      />
    ),
    none: <Trans i18nKey="finalizeEmailNoOne" defaults="Don't email anyone" />,
  };
  return (
    <div className="flex flex-col gap-3">
      <Select
        items={items}
        value={mode}
        onValueChange={(value) => {
          if (value === "all" || value === "selected" || value === "none") {
            posthog?.capture("poll_finalize:notify_mode_change", {
              mode: value,
              ...pollEventProperties({
                pollId: poll.id,
                spaceId: poll.spaceId,
              }),
            });
            onModeChange(value);
          }
        }}
      >
        <SelectTrigger
          className="w-full"
          aria-label={t("notifyParticipants", {
            defaultValue: "Notify participants",
          })}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(["all", "selected", "none"] as const).map((value) => (
            <SelectItem key={value} value={value}>
              {items[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {mode === "all" && withoutEmailCount > 0 ? (
        <Alert variant="warning">
          <AlertTriangleIcon />
          <AlertDescription>
            <Trans
              i18nKey="finalizeNotifyMissingEmails"
              defaults="{count, plural, one {# participant has no email and won't be notified.} other {# participants have no email and won't be notified.}}"
              values={{ count: withoutEmailCount }}
            />
          </AlertDescription>
        </Alert>
      ) : null}
      {mode === "selected" ? (
        <NotifyStep
          compact={compact}
          optionId={optionId}
          selectedIds={selectedIds}
          onChange={onSelectedIdsChange}
        />
      ) : null}
    </div>
  );
}

export function PickedDateText({ option }: { option: RankedOption }) {
  const eventTimeZone = usePollEventTimeZone();
  const allDay = option.duration === 0;
  return (
    <>
      <EventDate
        value={option.startTime}
        allDay={allDay}
        timeZone={eventTimeZone}
        preset="dateFull"
      />
      {allDay ? null : (
        <>
          {", "}
          <EventTimeRange
            start={option.startTime}
            end={
              new Date(option.startTime.getTime() + option.duration * 60_000)
            }
            allDay={allDay}
            timeZone={eventTimeZone}
          />
        </>
      )}
    </>
  );
}

export function DetailRow({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 break-words text-sm leading-5">{children}</div>
    </div>
  );
}

// What the event will carry, laid out as the confirmation email shows it.
export function SummaryStep({
  option,
  showDate = true,
  showLocation = true,
  showPendingLink = false,
}: {
  option: RankedOption;
  /** Off where the date is already said, leaving just the time. */
  showDate?: boolean;
  showLocation?: boolean;
  /** Says a provider's meeting link is created on finalizing. */
  showPendingLink?: boolean;
}) {
  const poll = usePoll();
  const conferencing = poll.conferencing;
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <PickedDate option={option} showDate={showDate} />
      {showLocation && poll.location ? (
        <DetailRow icon={<MapPinIcon />}>{poll.location}</DetailRow>
      ) : null}
      {conferencing ? (
        <DetailRow
          icon={
            conferencing.provider === "custom" ? (
              <VideoIcon />
            ) : (
              <ConferencingProviderIcon
                provider={conferencing.provider}
                size={16}
              />
            )
          }
        >
          <div>
            {conferencing.provider === "custom"
              ? conferencing.label
              : conferencingProviderLabels[conferencing.provider]}
          </div>
          {conferencing.provider === "custom" && conferencing.uri ? (
            <div className="break-all text-muted-foreground">
              <a
                href={conferencing.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                {conferencing.uri}
              </a>
            </div>
          ) : showPendingLink && conferencing.provider !== "custom" ? (
            <div className="text-muted-foreground">
              <Trans
                i18nKey="finalizeConferencingLinkPending"
                defaults="The link will be generated after you finalize."
              />
            </div>
          ) : null}
        </DetailRow>
      ) : null}
    </div>
  );
}
