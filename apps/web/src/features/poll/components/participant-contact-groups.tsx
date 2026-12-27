"use client";

import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { ContactGroupNameForm } from "@/features/contact/group/components/contact-group-form-dialog";
import { ContactGroupsSubmenu } from "@/features/contact/group/components/contact-groups-submenu";
import {
  addParticipantToContactGroupAction,
  createParticipantContactGroupAction,
  removeParticipantFromContactGroupAction,
} from "@/features/poll/participant/actions";
import type { ParticipantContactGroups } from "@/features/poll/participant/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/**
 * The contact groups a participant is in, ticked and unticked from their
 * menu. Left out where the space can't use contacts, and for a response
 * without an email address.
 */
export function ParticipantContactGroupsSubmenu({
  participantId,
  email,
  contactGroups,
  onNewGroup,
}: {
  participantId: string;
  email: string | null;
  contactGroups: ParticipantContactGroups | null;
  onNewGroup: () => void;
}) {
  const { t } = useTranslation();
  const addToGroup = useSafeAction(addParticipantToContactGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const removeFromGroup = useSafeAction(
    removeParticipantFromContactGroupAction,
    { invalidates: ["polls.invites.suggestions"] },
  );
  const groupIds = contactGroups?.groupIdsByParticipant[participantId];

  if (!contactGroups || !groupIds) {
    return null;
  }

  return (
    <ContactGroupsSubmenu
      label={<Trans i18nKey="addToGroup" defaults="Add to group" />}
      groups={contactGroups.groups}
      groupIds={groupIds}
      onToggle={async ({ groupId, checked }) => {
        if (!checked) {
          return removeFromGroup.executeOrThrow({ participantId, groupId });
        }
        const result = await addToGroup.executeOrThrow({
          participantId,
          groupId,
        });
        // The tick shows the group; that they were saved too is news.
        if (result.ok && result.created) {
          toast.success(
            t("participantAddedToContacts", {
              defaultValue: "{email} added to contacts",
              email,
            }),
          );
        }
        return result;
      }}
      onNewGroup={onNewGroup}
    />
  );
}

/** Creates a contact group with a participant in it. */
export function NewParticipantContactGroupDialog({
  participantId,
  ...dialogProps
}: DialogProps & { participantId: string }) {
  const { t } = useTranslation();
  const createGroup = useSafeAction(createParticipantContactGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });

  return (
    <Dialog {...dialogProps}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="newContactGroup" defaults="New group" />
          </DialogTitle>
        </DialogHeader>
        <ContactGroupNameForm
          submitLabel={
            <Trans i18nKey="createContactGroup" defaults="Create group" />
          }
          isPending={createGroup.isPending}
          onSubmit={async (name) => {
            const result = await createGroup.executeOrThrow({
              participantId,
              name,
            });
            if (!result.ok && result.reason === "name_taken") {
              return result.reason;
            }
            dialogProps.onOpenChange?.(false);
            if (result.ok) {
              toast.success(
                t("contactsAddedToGroup", {
                  defaultValue:
                    "{count, plural, =0 {Already in {group}} one {# contact added to {group}} other {# contacts added to {group}}}",
                  count: result.count,
                  group: result.group.name,
                }),
              );
              return;
            }
            toast.error(
              result.reason === "space_changed"
                ? t("contactGroupSpaceChanged", {
                    defaultValue:
                      "You switched to another space. Nothing was changed.",
                  })
                : t("participantNotFound", {
                    defaultValue: "This response no longer exists",
                  }),
            );
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
