"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { passwordManagerIgnoreProps } from "@rallly/ui";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@rallly/ui/field";
import { Input } from "@rallly/ui/input";
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { Controller, useForm } from "react-hook-form";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { createContactAction, updateContactAction } from "../actions";
import { CONTACT_GROUP_MAX_CONTACTS } from "../group/constants";
import { createContactSchema } from "../schema";

type EditableContact = { id: string; email: string; name: string };

/**
 * Adds a contact, to `group` as well when one is given, or edits `contact`.
 */
export function ContactFormDialog({
  spaceId,
  contact,
  group,
  ...dialogProps
}: DialogProps & {
  /** The space on screen, which a new contact is added to. */
  spaceId: string;
  contact?: EditableContact;
  group?: { id: string; name: string };
}) {
  return (
    <Dialog {...dialogProps}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {contact ? (
              <Trans i18nKey="editContact" defaults="Edit contact" />
            ) : (
              <Trans i18nKey="addContact" defaults="Add contact" />
            )}
          </DialogTitle>
          {group ? (
            <DialogDescription>
              <Trans
                i18nKey="addContactToGroupDescription"
                defaults="They will be added to {group}."
                values={{ group: group.name }}
              />
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from the
            contact as it is now rather than as it was first rendered. */}
        <ContactForm
          spaceId={spaceId}
          contact={contact}
          group={group}
          onDone={() => dialogProps.onOpenChange?.(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ContactForm({
  spaceId,
  contact,
  group,
  onDone,
}: {
  spaceId: string;
  contact?: EditableContact;
  group?: { id: string; name: string };
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const createContact = useSafeAction(createContactAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const updateContact = useSafeAction(updateContactAction, {
    invalidates: ["polls.invites.suggestions"],
  });
  const isPending = createContact.isPending || updateContact.isPending;

  const id = React.useId();
  const form = useForm({
    resolver: zodResolver(createContactSchema),
    defaultValues: {
      email: contact?.email ?? "",
      name: contact?.name ?? "",
    },
  });

  return (
    <form
      className="grid gap-4"
      onSubmit={form.handleSubmit(async (values) => {
        // Enter still submits while the button shows its spinner
        if (isPending) {
          return;
        }
        try {
          const result = contact
            ? await updateContact.executeOrThrow({
                id: contact.id,
                ...values,
              })
            : await createContact.executeOrThrow({
                ...values,
                spaceId,
                groupId: group?.id,
              });

          if (result.ok) {
            if (group && "created" in result && !result.created) {
              toast.success(
                t("existingContactAddedToGroup", {
                  defaultValue:
                    "{email} was already a contact and is now in {group}",
                  email: values.email,
                  group: group.name,
                }),
              );
            }
            onDone();
            return;
          }

          if (result.reason === "email_taken") {
            form.setError("email", {
              message: t("contactEmailTaken", {
                defaultValue: "A contact with this email already exists",
              }),
            });
            return;
          }

          if (result.reason === "group_not_found") {
            toast.error(
              t("contactGroupNotFound", {
                defaultValue: "This group no longer exists",
              }),
            );
            return;
          }

          if (result.reason === "group_full") {
            toast.error(
              t("contactGroupFull", {
                defaultValue: "A group can have up to {max, number} contacts",
                max: CONTACT_GROUP_MAX_CONTACTS,
              }),
            );
            return;
          }

          if (result.reason === "space_changed") {
            toast.error(
              t("contactGroupSpaceChanged", {
                defaultValue:
                  "You switched to another space. Nothing was changed.",
              }),
            );
            onDone();
            return;
          }

          // Someone else deleted the contact while it was open.
          toast.error(
            t("contactNotFound", {
              defaultValue: "This contact no longer exists",
            }),
          );
          onDone();
        } catch {
          // useSafeAction reports the error
        }
      })}
    >
      <FieldGroup>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-name`}>
                <Trans i18nKey="contactName" defaults="Name" />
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
                      i18nKey="contactNameRequired"
                      defaults="Name is required"
                    />
                  ) : null}
                </FieldError>
              ) : null}
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="email"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-email`}>
                <Trans i18nKey="email" defaults="Email" />
              </FieldLabel>
              <Input
                {...field}
                id={`${id}-email`}
                type="email"
                inputMode="email"
                autoComplete="off"
                aria-required
                aria-invalid={fieldState.invalid}
                aria-describedby={
                  fieldState.invalid ? `${id}-email-error` : undefined
                }
                {...passwordManagerIgnoreProps}
              />
              {fieldState.invalid ? (
                <FieldError
                  id={`${id}-email-error`}
                  errors={[fieldState.error]}
                />
              ) : null}
            </Field>
          )}
        />
      </FieldGroup>
      <DialogPending when={isPending} />
      <DialogFooter>
        <DialogClose render={<Button />}>
          <Trans i18nKey="cancel" defaults="Cancel" />
        </DialogClose>
        <Button variant="primary" type="submit" loading={isPending}>
          {contact ? (
            <Trans i18nKey="save" defaults="Save" />
          ) : (
            <Trans i18nKey="addContact" defaults="Add contact" />
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
