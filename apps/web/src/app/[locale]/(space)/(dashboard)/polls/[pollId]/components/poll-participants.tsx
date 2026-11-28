"use client";

import { Badge } from "@rallly/ui/badge";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { MoreHorizontalIcon, TrashIcon } from "lucide-react";
import type React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import {
  CopyEditLinkMenuItem,
  DeleteParticipantModal,
} from "@/features/poll/components/participant-dropdown";
import { Trans, useTranslation } from "@/i18n/client";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { ChatBubble } from "./chat-bubble";

type Participant = {
  id: string;
  name: string;
  email: string | null;
  image: string | null;
  note: string | null;
  respondedAt: Date;
  viaInvite: boolean;
  editUrl: string;
};

/** Everyone who responded, with how and when, their note and their actions. */
export function PollParticipants({
  title,
  participants,
}: {
  title: React.ReactNode;
  participants: Participant[];
}) {
  return (
    // Titled above the card, like Activity.
    <section
      aria-labelledby="poll-participants"
      className="flex flex-col gap-4"
    >
      <h2 id="poll-participants" className="px-1 font-medium text-sm">
        {title}
        <span className="ml-2 font-normal text-muted-foreground tabular-nums">
          {participants.length}
        </span>
      </h2>
      <ul className="divide-y divide-button-outline overflow-hidden rounded-xl border border-button-outline bg-card text-card-foreground dark:bg-foreground/[0.03]">
        {participants.map((participant) => (
          <ParticipantRow key={participant.id} participant={participant} />
        ))}
      </ul>
    </section>
  );
}

function ParticipantRow({ participant }: { participant: Participant }) {
  return (
    <li className="flex flex-col gap-2 py-2.5 pr-3 pl-5">
      <div className="flex min-w-0 items-center gap-3">
        <OptimizedAvatarImage
          size="sm"
          name={participant.name}
          src={participant.image ?? undefined}
        />
        <p className="flex min-w-0 flex-1 items-baseline gap-2 text-sm">
          <span className="truncate">{participant.name}</span>
          {/* Gives way first, so the name keeps its room; on phones the
            name takes the whole line. */}
          {participant.email ? (
            <span className="hidden shrink-[100] truncate text-muted-foreground sm:inline">
              {participant.email}
            </span>
          ) : null}
        </p>
        {participant.viaInvite ? (
          <Badge
            variant="secondary"
            size="sm"
            className="shrink-0 max-sm:hidden"
          >
            <Trans i18nKey="pollParticipantsInvited" defaults="Invited" />
          </Badge>
        ) : null}
        <span className="shrink-0 whitespace-nowrap text-muted-foreground text-sm">
          <RelativeTime value={participant.respondedAt} />
        </span>
        <ParticipantActions participant={participant} />
      </div>
      {/* Indented past the avatar, so the note sits under the name. */}
      {participant.note ? (
        <div className="pl-9 text-sm">
          <ChatBubble>{participant.note}</ChatBubble>
        </div>
      ) : null}
    </li>
  );
}

function ParticipantActions({ participant }: { participant: Participant }) {
  const { t } = useTranslation();
  const deleteDialog = useDialog();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("pollParticipantsActions", {
                defaultValue: "Actions for {name}",
                name: participant.name,
              })}
            />
          }
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <CopyEditLinkMenuItem
            editUrl={participant.editUrl}
            participantName={participant.name}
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
      <DeleteParticipantModal
        {...deleteDialog.dialogProps}
        participantId={participant.id}
        participantName={participant.name}
      />
    </>
  );
}
