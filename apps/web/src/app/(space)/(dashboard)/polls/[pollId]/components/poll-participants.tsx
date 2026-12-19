"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { MoreHorizontalIcon, TrashIcon, UsersIcon } from "lucide-react";
import type React from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { AddToContactsMenuItem } from "@/features/poll/components/add-to-contacts-menu-item";
import { ChatBubble } from "@/features/poll/components/chat-bubble";
import {
  NewParticipantContactGroupDialog,
  ParticipantContactGroupsSubmenu,
} from "@/features/poll/components/participant-contact-groups";
import {
  CopyEditLinkMenuItem,
  DeleteParticipantModal,
  EditResponseMenuItem,
} from "@/features/poll/components/participant-dropdown";
import type { ParticipantContactGroups } from "@/features/poll/participant/types";
import { Trans, useTranslation } from "@/i18n/client";
import { RelativeTime } from "@/lib/datetime/relative-time";
import { PollPanel, PollSection, panelClassName } from "./poll-section";

type Participant = {
  id: string;
  name: string;
  email: string | null;
  image: string | null;
  note: string | null;
  respondedAt: Date;
  editUrl: string;
};

/**
 * Everyone who responded, with when, their note and their actions. Always
 * shown: before anyone responds it says where responses will appear.
 */
export function PollParticipants({
  title,
  participants,
  contactGroups,
}: {
  title: React.ReactNode;
  participants: Participant[];
  /** Null where the space can't use contacts. */
  contactGroups: ParticipantContactGroups | null;
}) {
  return (
    <PollSection id="poll-participants" title={title}>
      {participants.length === 0 ? (
        <PollPanel>
          <EmptyState>
            <EmptyStateIcon>
              <UsersIcon />
            </EmptyStateIcon>
            <EmptyStateTitle>
              <Trans
                i18nKey="pollResponsesEmptyTitle"
                defaults="No responses yet"
              />
            </EmptyStateTitle>
            <EmptyStateDescription>
              <Trans
                i18nKey="pollResponsesEmptyDescription"
                defaults="When participants respond, they'll appear here."
              />
            </EmptyStateDescription>
          </EmptyState>
        </PollPanel>
      ) : (
        // One grid for every row, so times and actions line up.
        <ul
          className={cn(
            panelClassName,
            "grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-3 divide-y divide-button-outline overflow-hidden",
          )}
        >
          {participants.map((participant) => (
            <ParticipantRow
              key={participant.id}
              participant={participant}
              contactGroups={contactGroups}
            />
          ))}
        </ul>
      )}
    </PollSection>
  );
}

function ParticipantRow({
  participant,
  contactGroups,
}: {
  participant: Participant;
  contactGroups: ParticipantContactGroups | null;
}) {
  return (
    <li className="col-span-full grid grid-cols-subgrid items-center gap-y-1 py-3 pr-3 pl-(--panel-inset) max-sm:pr-2">
      <OptimizedAvatarImage
        size="sm"
        name={participant.name}
        src={participant.image ?? undefined}
      />
      {/* The email gives way before the name does. Phones drop it. */}
      <span className="flex min-w-0 items-baseline gap-2 text-sm">
        <span className="max-w-full shrink-0 truncate">{participant.name}</span>
        {participant.email ? (
          <span className="min-w-0 truncate text-muted-foreground max-sm:hidden">
            {participant.email}
          </span>
        ) : null}
      </span>
      <span className="whitespace-nowrap text-end text-muted-foreground text-sm">
        <RelativeTime value={participant.respondedAt} />
      </span>
      <ParticipantActions
        participant={participant}
        contactGroups={contactGroups}
      />
      {/* Under the name, past the avatar. */}
      {participant.note ? (
        <div className="col-start-2 -col-end-1 text-sm">
          <ChatBubble>{participant.note}</ChatBubble>
        </div>
      ) : null}
    </li>
  );
}

function ParticipantActions({
  participant,
  contactGroups,
}: {
  participant: Participant;
  contactGroups: ParticipantContactGroups | null;
}) {
  const { t } = useTranslation();
  const newGroupDialog = useDialog();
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
          <EditResponseMenuItem editUrl={participant.editUrl} />
          <CopyEditLinkMenuItem
            editUrl={participant.editUrl}
            participantName={participant.name}
          />
          <AddToContactsMenuItem
            participantId={participant.id}
            email={participant.email}
          />
          <ParticipantContactGroupsSubmenu
            participantId={participant.id}
            email={participant.email}
            contactGroups={contactGroups}
            onNewGroup={() => newGroupDialog.trigger()}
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
      <NewParticipantContactGroupDialog
        {...newGroupDialog.dialogProps}
        participantId={participant.id}
      />
      <DeleteParticipantModal
        {...deleteDialog.dialogProps}
        participantId={participant.id}
        participantName={participant.name}
      />
    </>
  );
}
