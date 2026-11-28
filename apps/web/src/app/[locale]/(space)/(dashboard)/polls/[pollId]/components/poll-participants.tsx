"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import {
  LinkIcon,
  MailIcon,
  MoreHorizontalIcon,
  TrashIcon,
} from "lucide-react";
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
    <li className="flex items-start gap-3 py-3 pr-3 pl-5">
      <OptimizedAvatarImage
        size="md"
        name={participant.name}
        src={participant.image ?? undefined}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm">{participant.name}</p>
          <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
            {/* How they responded, as an icon named for screen readers. */}
            {participant.viaInvite ? (
              <MailIcon className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <LinkIcon className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="sr-only">
              {participant.viaInvite ? (
                <Trans i18nKey="overviewViaInvite" defaults="Email invite" />
              ) : (
                <Trans i18nKey="overviewViaLink" defaults="Shared link" />
              )}
            </span>
            <RelativeTime value={participant.respondedAt} />
          </p>
        </div>
        {participant.note ? (
          <div className="text-sm">
            <ChatBubble>{participant.note}</ChatBubble>
          </div>
        ) : null}
      </div>
      <ParticipantActions participant={participant} />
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
