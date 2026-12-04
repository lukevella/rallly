"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Trans, useTranslation } from "@/i18n/client";
import { createContactAction, updateContactAction } from "../actions";
import { createContactSchema } from "../schema";

type EditableContact = { id: string; email: string; name: string | null };

/** Adds a contact, or edits `contact` when one is given. */
export function ContactFormDialog({
  contact,
  ...dialogProps
}: DialogProps & { contact?: EditableContact }) {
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
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from the
            contact as it is now rather than as it was first rendered. */}
        <ContactForm
          contact={contact}
          onDone={() => dialogProps.onOpenChange?.(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ContactForm({
  contact,
  onDone,
}: {
  contact?: EditableContact;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const createContact = useMutation(mutationOptions(createContactAction));
  const updateContact = useMutation(mutationOptions(updateContactAction));
  const isPending = createContact.isPending || updateContact.isPending;

  const form = useForm({
    resolver: zodResolver(createContactSchema),
    defaultValues: {
      email: contact?.email ?? "",
      name: contact?.name ?? "",
    },
  });

  return (
    <Form {...form}>
      <form
        className="grid gap-4"
        onSubmit={form.handleSubmit(async (values) => {
          try {
            const result = contact
              ? await updateContact.mutateAsync({
                  id: contact.id,
                  ...values,
                })
              : await createContact.mutateAsync(values);

            if (result.ok) {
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

            // Someone else deleted the contact while it was open.
            toast.error(
              t("contactNotFound", {
                defaultValue: "This contact no longer exists",
              }),
            );
            onDone();
          } catch {
            // The mutation cache toasts the error
          }
        })}
      >
        <div className="space-y-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey="contactName" defaults="Name" />
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    autoFocus
                    autoComplete="off"
                    {...passwordManagerIgnoreProps}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey="email" defaults="Email" />
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    {...passwordManagerIgnoreProps}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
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
    </Form>
  );
}
