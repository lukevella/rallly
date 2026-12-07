"use client";

import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import React from "react";
import {
  ListSelectionBar,
  useListSelection,
} from "@/components/list-selection";
import { Trans, useTranslation } from "@/i18n/client";
import { deleteContactsAction } from "../actions";
import { useContactsNavigation } from "../client";
import type { ContactSourceFilter, DeleteContactsInput } from "../schema";

/**
 * The bulk action bar of the contacts list. The search, filter, total and
 * time all come from the same server read, never from the URL, which can be
 * ahead of the list on screen.
 */
export function ContactsBulkDelete({
  query,
  source,
  total,
  asOf,
}: {
  query?: string;
  source: ContactSourceFilter;
  total: number;
  asOf: Date;
}) {
  const { t } = useTranslation();
  const { isNavigating } = useContactsNavigation();
  const { selection, getCount, clear, areaRef } = useListSelection();
  const dialog = useDialog();
  // Fixed when the dialog opens, so what is deleted is what was confirmed
  // even if the list refreshes underneath.
  const [confirming, setConfirming] = React.useState<{
    input: DeleteContactsInput;
    count: number;
  } | null>(null);

  const deleteContacts = useMutation(
    mutationOptions(deleteContactsAction, {
      onSuccess: ({ count }) => {
        dialog.dismiss();
        clear();
        toast.success(
          t("contactsDeleted", {
            defaultValue:
              "{count, plural, one {1 contact deleted} other {# contacts deleted}}",
            count,
          }),
        );
      },
      onError: () => {
        dialog.dismiss();
      },
    }),
  );

  return (
    <>
      <ListSelectionBar total={total}>
        <Button
          ref={dialog.triggerProps.ref}
          variant="actionBar"
          disabled={isNavigating}
          onClick={() => {
            setConfirming({
              input:
                selection.mode === "all"
                  ? { ...selection, query, source, asOf }
                  : selection,
              count: getCount(total),
            });
            dialog.trigger();
          }}
        >
          <Trash2Icon />
          <Trans i18nKey="delete" defaults="Delete" />
        </Button>
      </ListSelectionBar>
      {/* Outside the bar, which unmounts when the selection clears */}
      <Dialog
        {...dialog.dialogProps}
        onOpenChangeComplete={(open) => {
          // The button that opened the dialog went with the selection, and
          // the rows may be gone too.
          if (!open && !dialog.triggerProps.ref.current) {
            areaRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <DialogContent
          size="sm"
          finalFocus={() => dialog.triggerProps.ref.current ?? false}
        >
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="deleteContacts" defaults="Delete contacts" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deleteContactsConfirmation"
                defaults="Delete {count, plural, one {1 contact} other {# contacts}} from this space? Polls they were invited to are not affected."
                values={{ count: confirming?.count ?? 0 }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="destructive"
              loading={deleteContacts.isPending}
              onClick={() => {
                if (confirming) {
                  deleteContacts.mutate(confirming.input);
                }
              }}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </Button>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
