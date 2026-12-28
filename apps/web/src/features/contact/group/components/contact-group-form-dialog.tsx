"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
} from "@rallly/ui/dialog";
import { Field, FieldError, FieldLabel } from "@rallly/ui/field";
import { Input } from "@rallly/ui/input";
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { Controller, useForm } from "react-hook-form";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import type { ContactSelection } from "../../schema";
import { createContactGroupAction, renameContactGroupAction } from "../actions";
import { CONTACT_GROUP_MAX_CONTACTS } from "../constants";
import {
  CONTACT_GROUP_NAME_MAX_LENGTH,
  contactGroupFormSchema,
} from "../schema";

type GroupFormProps = {
  spaceId: string;
  /** Renames this group instead of creating one. */
  group?: { id: string; name: string };
  /** The contacts a new group starts with; null stops the submit. */
  getSelection?: () => ContactSelection | null;
  onCreated?: (group: { id: string; name: string }) => void;
};

/** Creates a group, or renames `group` when one is given. */
export function ContactGroupFormDialog({
  spaceId,
  group,
  getSelection,
  onCreated,
  ...dialogProps
}: DialogProps & GroupFormProps) {
  return (
    <Dialog {...dialogProps}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {group ? (
              <Trans i18nKey="renameContactGroup" defaults="Rename group" />
            ) : (
              <Trans i18nKey="newContactGroup" defaults="New group" />
            )}
          </DialogTitle>
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from the name as
            it is now. */}
        <ContactGroupForm
          spaceId={spaceId}
          group={group}
          getSelection={getSelection}
          onCreated={onCreated}
          onDone={() => dialogProps.onOpenChange?.(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ContactGroupForm({
  spaceId,
  group,
  getSelection,
  onCreated,
  onDone,
}: GroupFormProps & { onDone: () => void }) {
  const { t } = useTranslation();
  const createGroup = useSafeAction(createContactGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const renameGroup = useSafeAction(renameContactGroupAction, {
    invalidates: ["polls.invites.suggestions"],
  });

  const rename = async (groupId: string, name: string) => {
    const result = await renameGroup.executeOrThrow({
      spaceId,
      id: groupId,
      name,
    });
    if (result.ok) {
      onDone();
      return;
    }
    if (result.reason === "name_taken") {
      return result.reason;
    }
    toast.error(
      result.reason === "space_changed"
        ? t("contactGroupSpaceChanged", {
            defaultValue: "You switched to another space. Nothing was changed.",
          })
        : t("contactGroupNotFound", {
            defaultValue: "This group no longer exists",
          }),
    );
    onDone();
  };

  const create = async (name: string) => {
    const selection = getSelection?.();
    if (selection === null) {
      return;
    }
    const result = await createGroup.executeOrThrow({
      spaceId,
      name,
      selection,
    });
    if (result.ok) {
      onDone();
      onCreated?.(result.group);
      toast.success(
        selection
          ? t("contactsAddedToGroup", {
              defaultValue:
                "{count, plural, =0 {Already in {group}} one {# contact added to {group}} other {# contacts added to {group}}}",
              count: result.count,
              group: result.group.name,
            })
          : t("contactGroupCreated", { defaultValue: "Group created" }),
      );
      return;
    }
    if (result.reason === "name_taken") {
      return result.reason;
    }
    toast.error(
      result.reason === "group_full"
        ? t("contactGroupFull", {
            defaultValue: "A group can have up to {max, number} contacts",
            max: CONTACT_GROUP_MAX_CONTACTS,
          })
        : t("contactGroupSpaceChanged", {
            defaultValue: "You switched to another space. Nothing was changed.",
          }),
    );
    onDone();
  };

  return (
    <ContactGroupNameForm
      defaultName={group?.name}
      submitLabel={
        group ? (
          <Trans i18nKey="save" defaults="Save" />
        ) : (
          <Trans i18nKey="createContactGroup" defaults="Create group" />
        )
      }
      isPending={createGroup.isPending || renameGroup.isPending}
      onSubmit={(name) => (group ? rename(group.id, name) : create(name))}
    />
  );
}

/** Asks for a group's name, inside a dialog. */
export function ContactGroupNameForm({
  defaultName = "",
  submitLabel,
  isPending,
  onSubmit,
}: {
  defaultName?: string;
  submitLabel: React.ReactNode;
  isPending: boolean;
  /**
   * Saves the group. A name already in use is shown on the field; a rejection
   * is already reported to the user.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: most outcomes return nothing
  onSubmit: (name: string) => Promise<"name_taken" | void>;
}) {
  const { t } = useTranslation();
  const id = React.useId();
  const form = useForm({
    resolver: zodResolver(contactGroupFormSchema),
    defaultValues: { name: defaultName },
  });

  return (
    <form
      className="grid gap-4"
      onSubmit={form.handleSubmit(async ({ name }) => {
        // Enter still submits while the button shows its spinner
        if (isPending) {
          return;
        }
        try {
          if ((await onSubmit(name)) === "name_taken") {
            form.setError("name", {
              message: t("contactGroupNameTaken", {
                defaultValue: "A group with this name already exists",
              }),
            });
          }
        } catch {
          // useSafeAction reports the error
        }
      })}
    >
      <Controller
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={`${id}-name`}>
              <Trans i18nKey="contactGroupName" defaults="Group name" />
            </FieldLabel>
            <Input
              {...field}
              id={`${id}-name`}
              autoFocus
              autoComplete="off"
              aria-required
              aria-invalid={fieldState.invalid}
              aria-describedby={
                fieldState.invalid ? `${id}-name-error` : undefined
              }
              {...passwordManagerIgnoreProps}
            />
            {fieldState.invalid ? (
              <FieldError id={`${id}-name-error`} errors={[fieldState.error]}>
                {fieldState.error?.type === "too_small" ? (
                  <Trans
                    i18nKey="contactGroupNameRequired"
                    defaults="Group name is required"
                  />
                ) : fieldState.error?.type === "too_big" ? (
                  <Trans
                    i18nKey="contactGroupNameTooLong"
                    defaults="Group name can be up to {max} characters"
                    values={{ max: CONTACT_GROUP_NAME_MAX_LENGTH }}
                  />
                ) : null}
              </FieldError>
            ) : null}
          </Field>
        )}
      />
      <DialogPending when={isPending} />
      <DialogFooter>
        <DialogClose render={<Button />}>
          <Trans i18nKey="cancel" defaults="Cancel" />
        </DialogClose>
        <Button variant="primary" type="submit" loading={isPending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
