"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { DropdownMenuItem } from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { ContactRoundIcon } from "lucide-react";
import { contactEmailSchema } from "@/features/contact/schema";
import { canUseContacts } from "@/features/contact/utils";
import { addParticipantToContactsAction } from "@/features/poll/participant/actions";
import { useSpace } from "@/features/space/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";

/**
 * Saves someone who responded to a poll as a contact. Left out where the
 * space can't use contacts, and for a response without an email address.
 */
export function AddToContactsMenuItem({
  participantId,
  email,
}: {
  participantId: string;
  email: string | null;
}) {
  const { t } = useTranslation();
  const { data: space } = useSpace();
  const isContactsEnabled = useFeatureFlag("contacts") && canUseContacts(space);
  // The menu unmounts this item as it closes, so the result is handled in
  // the mutation's own options, which still run.
  const addToContacts = useMutation(
    mutationOptions(addParticipantToContactsAction, {
      onSuccess: (result) => {
        if (result.ok) {
          toast.success(
            t("participantAddedToContacts", {
              defaultValue: "{email} added to contacts",
              email,
            }),
          );
          return;
        }
        switch (result.reason) {
          case "email_taken":
            toast.info(
              t("participantAlreadyContact", {
                defaultValue: "{email} is already a contact",
                email,
              }),
            );
            return;
          case "space_changed":
            toast.error(
              t("contactGroupSpaceChanged", {
                defaultValue:
                  "You switched to another space. Nothing was changed.",
              }),
            );
            return;
          default:
            toast.error(
              t("participantNotFound", {
                defaultValue: "This response no longer exists",
              }),
            );
        }
      },
    }),
  );

  if (!isContactsEnabled || !contactEmailSchema.safeParse(email).success) {
    return null;
  }

  return (
    <DropdownMenuItem onClick={() => addToContacts.mutate({ participantId })}>
      <ContactRoundIcon />
      <Trans i18nKey="addToContacts" defaults="Add to contacts" />
    </DropdownMenuItem>
  );
}
