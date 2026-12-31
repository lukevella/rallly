"use client";

import { Alert, AlertDescription } from "@rallly/ui/alert";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@rallly/ui/alert-dialog";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
} from "@rallly/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@rallly/ui/field";
import { RadioGroup, RadioGroupItem } from "@rallly/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { toast } from "@rallly/ui/sonner";
import { VideoOffIcon } from "lucide-react";
import React from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { removeMemberAction } from "@/features/space/member/actions";
import type { MemberContentSummary } from "@/features/space/member/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export type RemovalRecipient = {
  id: string;
  name: string;
  image?: string;
  isActor: boolean;
};

type Outcome = "reassign" | "unassign" | "delete";

export type RemovedMemberContent =
  | { reassignTo: string }
  | { unassign: true }
  | { delete: true };

function hasActiveContent(summary: MemberContentSummary) {
  return Object.values(summary.active).some((count) => count > 0);
}

function hasAnyContent(summary: MemberContentSummary) {
  return (
    hasActiveContent(summary) ||
    summary.finished.polls + summary.finished.events > 0
  );
}

function RecipientLabel({ recipient }: { recipient: RemovalRecipient }) {
  return (
    <span className="flex items-center gap-2">
      <OptimizedAvatarImage
        src={recipient.image}
        name={recipient.name}
        size="sm"
      />
      <span className="truncate">{recipient.name}</span>
    </span>
  );
}

function ContentGroup({
  title,
  children,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3 className="font-medium text-sm">{title}</h3>
      <ul className="mt-1 text-muted-foreground text-sm">{children}</ul>
    </div>
  );
}

function ContentSummary({ summary }: { summary: MemberContentSummary }) {
  const { active, finished } = summary;

  return (
    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
      <ContentGroup
        title={<Trans i18nKey="removeMemberActive" defaults="Active" />}
      >
        {hasActiveContent(summary) ? (
          <>
            {active.polls > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberOpenPolls"
                  defaults="{count, plural, one {# open poll} other {# open polls}}"
                  values={{ count: active.polls }}
                />
              </li>
            ) : null}
            {active.events > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberUpcomingEvents"
                  defaults="{count, plural, one {# upcoming event} other {# upcoming events}}"
                  values={{ count: active.events }}
                />
              </li>
            ) : null}
            {active.eventTypes > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberEventTypes"
                  defaults="{count, plural, one {# event type} other {# event types}}"
                  values={{ count: active.eventTypes }}
                />
              </li>
            ) : null}
            {active.sheets > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberSheets"
                  defaults="{count, plural, one {# sheet} other {# sheets}}"
                  values={{ count: active.sheets }}
                />
              </li>
            ) : null}
            {active.contacts > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberContacts"
                  defaults="{count, plural, one {# contact} other {# contacts}}"
                  values={{ count: active.contacts }}
                />
              </li>
            ) : null}
            {active.contactGroups > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberContactGroups"
                  defaults="{count, plural, one {# contact group} other {# contact groups}}"
                  values={{ count: active.contactGroups }}
                />
              </li>
            ) : null}
          </>
        ) : (
          <li>
            <Trans
              i18nKey="removeMemberNoActiveContent"
              defaults="No open polls or upcoming events"
            />
          </li>
        )}
      </ContentGroup>
      <ContentGroup
        title={<Trans i18nKey="removeMemberFinished" defaults="Finished" />}
      >
        {finished.polls + finished.events > 0 ? (
          <>
            {finished.polls > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberClosedPolls"
                  defaults="{count, plural, one {# closed poll} other {# closed polls}}"
                  values={{ count: finished.polls }}
                />
              </li>
            ) : null}
            {finished.events > 0 ? (
              <li>
                <Trans
                  i18nKey="removeMemberPastEvents"
                  defaults="{count, plural, one {# past event} other {# past events}}"
                  values={{ count: finished.events }}
                />
              </li>
            ) : null}
          </>
        ) : (
          <li>
            <Trans
              i18nKey="removeMemberNoFinishedContent"
              defaults="No closed polls or past events"
            />
          </li>
        )}
      </ContentGroup>
    </div>
  );
}

function OutcomeOption({
  value,
  title,
  description,
}: {
  value: Outcome;
  title: React.ReactNode;
  description: React.ReactNode;
}) {
  const id = `remove-member-outcome-${value}`;
  return (
    <FieldLabel htmlFor={id}>
      <Field orientation="horizontal">
        <RadioGroupItem
          value={value}
          id={id}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-description`}
        />
        <FieldContent>
          <FieldTitle id={`${id}-title`}>{title}</FieldTitle>
          <FieldDescription id={`${id}-description`}>
            {description}
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  );
}

export function RemoveMemberDialog({
  memberId,
  memberName,
  summary,
  recipients,
  ...dialogProps
}: {
  memberId: string;
  memberName: string;
  summary: MemberContentSummary;
  // Current, effective members other than the one leaving.
  recipients: RemovalRecipient[];
} & Pick<DialogProps, "open" | "onOpenChange">) {
  const { t } = useTranslation();
  const defaultRecipientId =
    recipients.find((recipient) => recipient.isActor)?.id ??
    recipients[0]?.id ??
    "";
  const canReassign = recipients.length > 0;
  const [outcome, setOutcome] = React.useState<Outcome>(
    hasActiveContent(summary) && canReassign ? "reassign" : "delete",
  );
  const [recipientId, setRecipientId] = React.useState(defaultRecipientId);

  const removeMember = useSafeAction(removeMemberAction, {
    invalidates: ["search", "polls.invites.suggestions"],
  });
  const removedMessage = t("removeMemberSuccess", {
    defaultValue: "Member removed successfully",
  });

  const handleRemove = async (content: RemovedMemberContent) => {
    let result: Awaited<ReturnType<typeof removeMember.executeOrThrow>>;
    try {
      result = await removeMember.executeOrThrow({ memberId, content });
    } catch {
      // useSafeAction reports the error
      return;
    }
    if (result && !result.ok) {
      toast.error(
        t("removeMemberRecipientUnavailable", {
          defaultValue:
            "The member you chose can no longer receive this content. Choose someone else.",
        }),
      );
      return;
    }
    dialogProps.onOpenChange?.(false);
    toast.success(removedMessage);
  };

  if (!hasAnyContent(summary)) {
    return (
      <AlertDialog {...dialogProps}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans i18nKey="removeMember" defaults="Remove member" />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="removeMemberConfirmation"
                defaults="Are you sure you want to remove this member?"
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={removeMember.isPending}
              onClick={() => {
                toast.promise(
                  removeMember.executeOrThrow({
                    memberId,
                    // Keeps what they may have created since the page loaded.
                    content: { unassign: true },
                  }),
                  {
                    loading: t("loading", { defaultValue: "Loading..." }),
                    success: removedMessage,
                  },
                );
              }}
            >
              <Trans i18nKey="confirm" defaults="Confirm" />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  const reassigning = outcome === "reassign";

  return (
    <Dialog {...dialogProps}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="removeMember" defaults="Remove member" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="removeMemberContentDescription"
              defaults="{name} will lose access to this space. Choose what happens to everything they created here."
              values={{ name: memberName }}
            />
          </DialogDescription>
        </DialogHeader>
        <ContentSummary summary={summary} />
        <RadioGroup
          aria-label={t("removeMemberOutcome", {
            defaultValue: "What happens to their content",
          })}
          value={outcome}
          onValueChange={(value) => {
            if (
              value === "reassign" ||
              value === "unassign" ||
              value === "delete"
            ) {
              setOutcome(value);
            }
          }}
        >
          {canReassign ? (
            <OutcomeOption
              value="reassign"
              title={
                <Trans i18nKey="removeMemberReassign" defaults="Reassign" />
              }
              description={
                <Trans
                  i18nKey="removeMemberReassignDescription"
                  defaults="Everything listed moves to another member, who becomes its organizer."
                />
              }
            />
          ) : null}
          <OutcomeOption
            value="unassign"
            title={
              <Trans
                i18nKey="removeMemberUnassign"
                defaults="Leave unassigned"
              />
            }
            description={
              summary.active.contacts + summary.active.contactGroups > 0 ? (
                <Trans
                  i18nKey="removeMemberUnassignWithContactsDescription"
                  defaults="Polls and events stay in the space for an admin to assign later. Contacts and groups are deleted."
                />
              ) : (
                <Trans
                  i18nKey="removeMemberUnassignDescription"
                  defaults="Everything listed stays in the space for an admin to assign later."
                />
              )
            }
          />
          <OutcomeOption
            value="delete"
            title={<Trans i18nKey="removeMemberDelete" defaults="Delete" />}
            description={
              summary.active.events > 0 ? (
                <Trans
                  i18nKey="removeMemberDeleteWithEventsDescription"
                  defaults="Everything listed is deleted. Attendees of upcoming events are told they are canceled."
                />
              ) : (
                <Trans
                  i18nKey="removeMemberDeleteDescription"
                  defaults="Everything listed is deleted."
                />
              )
            }
          />
        </RadioGroup>
        {reassigning ? (
          <Field>
            <FieldLabel htmlFor="remove-member-reassign-to">
              <Trans i18nKey="removeMemberReassignTo" defaults="Reassign to" />
            </FieldLabel>
            <Select
              items={Object.fromEntries(
                recipients.map((recipient) => [
                  recipient.id,
                  <RecipientLabel key={recipient.id} recipient={recipient} />,
                ]),
              )}
              value={recipientId}
              onValueChange={(value) => {
                if (value) {
                  setRecipientId(value);
                }
              }}
            >
              <SelectTrigger id="remove-member-reassign-to" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {recipients.map((recipient) => (
                  <SelectItem key={recipient.id} value={recipient.id}>
                    <RecipientLabel recipient={recipient} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        {reassigning && summary.activeEventsWithVideoCall > 0 ? (
          <Alert variant="warning">
            <VideoOffIcon />
            <AlertDescription>
              <Trans
                i18nKey="removeMemberVideoCallWarning"
                defaults="Video call links created by {name} may stop working."
                values={{ name: memberName }}
              />
            </AlertDescription>
          </Alert>
        ) : null}
        <DialogPending when={removeMember.isPending} />
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <Button
            variant={outcome === "delete" ? "destructive" : "primary"}
            loading={removeMember.isPending}
            disabled={reassigning && !recipientId}
            onClick={() =>
              handleRemove(
                reassigning
                  ? { reassignTo: recipientId }
                  : outcome === "unassign"
                    ? { unassign: true }
                    : { delete: true },
              )
            }
          >
            <Trans i18nKey="removeMember" defaults="Remove member" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
