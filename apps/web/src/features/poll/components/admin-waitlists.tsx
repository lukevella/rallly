"use client";

import {
  useParticipants,
  usePermissions,
  usePoll,
  usePollTimeZone,
} from "@/features/poll/client";
import { WaitlistControls } from "@/features/poll/components/waitlist-controls";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { formatDateTime } from "@/lib/datetime/format";

export function AdminWaitlists() {
  const poll = usePoll();
  const { participants } = useParticipants();
  const { canEditParticipant } = usePermissions();
  const { locale, timeFormat } = useDateTimeConfig();
  const { timeZone } = usePollTimeZone();
  if (
    !poll.maxParticipantsPerOption &&
    !participants.some((participant) => participant.waitlistOptionIds?.length)
  )
    return null;
  const max = poll.maxParticipantsPerOption;

  return (
    <div className="space-y-3">
      {participants
        .filter((participant) => canEditParticipant(participant.id))
        .map((participant) => {
          const options = poll.options.map((option) => ({
            id: option.id,
            label: formatDateTime(option.startTime, {
              preset: option.duration ? "datetime" : "dateFull",
              locale,
              timeFormat,
              timeZone: poll.floating || !option.duration ? "UTC" : timeZone,
            }),
            confirmed: participant.votes.some(
              (vote) => vote.optionId === option.id && vote.type === "yes",
            ),
            full:
              participants.filter((person) =>
                person.votes.some(
                  (vote) => vote.optionId === option.id && vote.type === "yes",
                ),
              ).length >= (max ?? Number.POSITIVE_INFINITY),
          }));
          if (
            !options.some(
              (option) =>
                (participant.waitlistOptionIds ?? []).includes(option.id) ||
                (option.full && !option.confirmed),
            )
          )
            return null;
          return (
            <div key={participant.id} className="space-y-1">
              <p className="font-medium text-sm">{participant.name}</p>
              <WaitlistControls
                participantId={participant.id}
                options={options}
                waitingOptionIds={participant.waitlistOptionIds ?? []}
                canRespond={poll.status === "open"}
                deadline={poll.deadline}
              />
            </div>
          );
        })}
    </div>
  );
}
