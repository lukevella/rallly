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
import { deletePollsAction } from "../actions";
import { POLLS_BULK_DELETE_MAX_IDS } from "../constants";
import type { DeletePollsInput, PollStatus } from "../schema";

/**
 * The bulk action bar of the polls list. The space, filters, total and time
 * all come from the same server read, never from the URL, which can be
 * ahead of the list on screen.
 */
export function PollsBulkDelete({
  spaceId,
  status,
  q,
  member,
  total,
  asOf,
  isNavigating,
}: {
  spaceId: string;
  status?: PollStatus;
  q?: string;
  member?: string;
  total: number;
  asOf: Date;
  isNavigating: boolean;
}) {
  const { t } = useTranslation();
  const { selection, getCount, clear, areaRef } = useListSelection();
  const dialog = useDialog();
  // The bar stays mounted while it animates out, so the button existing
  // doesn't mean it can take focus.
  const isBarOpen = getCount(total) > 0;
  // Fixed when the dialog opens, so what is deleted is what was confirmed
  // even if the list refreshes underneath.
  const [confirming, setConfirming] = React.useState<{
    input: DeletePollsInput;
    count: number;
    /** The server found more than the last confirmation said. */
    countChanged?: boolean;
  } | null>(null);

  const deletePolls = useMutation(
    mutationOptions(deletePollsAction, {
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
            t("pollsDeleteSpaceChanged", {
              defaultValue:
                "You switched to another space. Nothing was deleted.",
            }),
          );
          return;
        }

        toast.success(
          t("pollsDeleted", {
            defaultValue:
              "{count, plural, one {1 poll deleted} other {# polls deleted}}",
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
            if (ids.length > POLLS_BULK_DELETE_MAX_IDS) {
              toast.error(
                t("pollsDeleteTooMany", {
                  defaultValue:
                    "You can tick or untick up to {max, number} polls at a time. Use a search with select all instead.",
                  max: POLLS_BULK_DELETE_MAX_IDS,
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
                      status,
                      q,
                      member,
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
          if (!deletePolls.isPending) {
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
              <Trans i18nKey="deletePolls" defaults="Delete polls" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deletePollsConfirmation"
                defaults="Are you sure you want to delete {count, plural, one {1 poll} other {# polls}}?"
                values={{ count: confirming?.count ?? 0 }}
              />
            </DialogDescription>
            {/* Always mounted, so the change is announced */}
            <output aria-live="polite" className="not-empty:mt-2 block text-sm">
              {confirming?.countChanged ? (
                <Trans
                  i18nKey="deletePollsCountChanged"
                  defaults="The list has changed. {count, plural, one {1 poll now matches} other {# polls now match}} your selection."
                  values={{ count: confirming.count }}
                />
              ) : null}
            </output>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />} disabled={deletePolls.isPending}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              variant="destructive"
              loading={deletePolls.isPending}
              // loading only blocks the pointer; Enter would submit again
              disabled={deletePolls.isPending}
              onClick={() => {
                if (confirming) {
                  deletePolls.mutate(confirming.input);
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
