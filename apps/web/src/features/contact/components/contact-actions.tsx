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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useListSelection } from "@/components/list-selection";
import { Trans, useTranslation } from "@/i18n/client";
import { deleteContactAction } from "../actions";
import { ContactFormDialog } from "./contact-form-dialog";

export function ContactActions({
  contact,
}: {
  contact: { id: string; email: string; name: string | null };
}) {
  const { t } = useTranslation();
  const { forget } = useListSelection();
  const editDialog = useDialog();
  const deleteDialog = useDialog();
  const deleteContact = useMutation(
    mutationOptions(deleteContactAction, {
      onSuccess: () => {
        forget(contact.id);
        toast.success(t("contactDeleted", { defaultValue: "Contact deleted" }));
      },
      onSettled: () => {
        deleteDialog.dismiss();
      },
    }),
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("moreOptions", { defaultValue: "More options" })}
              variant="ghost"
              size="icon"
            />
          }
        >
          <MoreHorizontalIcon className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => editDialog.trigger()}>
            <PencilIcon />
            <Trans i18nKey="edit" defaults="Edit" />
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => deleteDialog.trigger()}
          >
            <Trash2Icon />
            <Trans i18nKey="delete" defaults="Delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ContactFormDialog {...editDialog.dialogProps} contact={contact} />
      <Dialog {...deleteDialog.dialogProps}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="deleteContact" defaults="Delete contact" />
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="deleteContactConfirmation"
                defaults="Delete {contact} from this space's contacts? Polls they were invited to are not affected."
                values={{ contact: contact.name ?? contact.email }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="destructive"
              loading={deleteContact.isPending}
              onClick={() => deleteContact.mutate({ id: contact.id })}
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
