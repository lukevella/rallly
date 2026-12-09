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
import { CONTACTS_BULK_DELETE_MAX_IDS } from "../constants";
import type { DeleteContactsInput } from "../schema";

/**
 * The bulk action bar of the contacts list. The space, search, total and time
 * all come from the same server read, never from the URL, which can be
 * ahead of the list on screen.
 */
export function ContactsBulkDelete({
  spaceId,
  query,
  total,
  asOf,
}: {
  spaceId: string;
  query?: string;
  total: number;
  asOf: Date;
}) {
  const { t } = useTranslation();
  const { isNavigating } = useContactsNavigation();
  const { selection, getCount, clear, areaRef } = useListSelection();
  const dialog = useDialog();
  // The bar stays mounted while it animates out, so the button existing
  // doesn't mean it can take focus.
  const isBarOpen = getCount(total) > 0;
  // Fixed when the dialog opens, so what is deleted is what was confirmed
  // even if the list refreshes underneath.
  const [confirming, setConfirming] = React.useState<{
    input: DeleteContactsInput;
    count: number;
    /** The server found more than the last confirmation said. */
    countChanged?: boolean;
  } | null>(null);

  const deleteContacts = useMutation(
    mutationOptions(deleteContactsAction, {
      onSuccess: (result) => {
        if (!result.ok && result.reason === "count_changed") {
          const { count } = result;
          setConfirming((current) =>
            current?.input.mode === "all"
              ? {
                  input: { ...current.input, confirmedCount: count },
                  count,
                  countChanged: true,
                }
              : current,
          );
          return;
        }

        dialog.dismiss();
        clear();

        if (!result.ok) {
          toast.error(
            t("contactsDeleteSpaceChanged", {
              defaultValue:
                "You switched to another space. Nothing was deleted.",
            }),
          );
          return;
        }

        toast.success(
          t("contactsDeleted", {
            defaultValue:
              "{count, plural, one {1 contact deleted} other {# contacts deleted}}",
            count: result.count,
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
          variant="actionBarDestructive"
          disabled={isNavigating}
          onClick={() => {
            const ids =
              selection.mode === "all" ? selection.excludedIds : selection.ids;
            if (ids.length > CONTACTS_BULK_DELETE_MAX_IDS) {
              toast.error(
                t("contactsDeleteTooMany", {
                  defaultValue:
                    "You can tick or untick up to {max, number} contacts at a time. Use a search with select all instead.",
                  max: CONTACTS_BULK_DELETE_MAX_IDS,
                }),
              );
              return;
            }
            const count = getCount(total);
            setConfirming({
              input:
                selection.mode === "all"
                  ? {
                      ...selection,
                      spaceId,
                      query,
                      asOf,
                      confirmedCount: count,
                    }
                  : { ...selection, spaceId },
              count,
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
        onOpenChange={(open) => {
          // The result belongs to this confirmation, so it stays until then.
          if (!deleteContacts.isPending) {
            dialog.dialogProps.onOpenChange(open);
          }
        }}
        onOpenChangeComplete={(open) => {
          // The button that opened the dialog went with the selection, and
          // the rows may be gone too.
          if (!open && !isBarOpen) {
            areaRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <DialogContent
          size="sm"
          finalFocus={() =>
            isBarOpen ? (dialog.triggerProps.ref.current ?? false) : false
          }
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
            {/* Always mounted, so the change is announced */}
            <output aria-live="polite" className="not-empty:mt-2 block text-sm">
              {confirming?.countChanged ? (
                <Trans
                  i18nKey="deleteContactsCountChanged"
                  defaults="The list has changed. {count, plural, one {1 contact now matches} other {# contacts now match}} your selection."
                  values={{ count: confirming.count }}
                />
              ) : null}
            </output>
          </DialogHeader>
          <DialogFooter>
            <DialogClose
              render={<Button />}
              disabled={deleteContacts.isPending}
            >
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              loading={deleteContacts.isPending}
              // loading only blocks the pointer; Enter would submit again
              disabled={deleteContacts.isPending}
              onClick={() => {
                if (confirming) {
                  deleteContacts.mutate(confirming.input);
                }
              }}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
