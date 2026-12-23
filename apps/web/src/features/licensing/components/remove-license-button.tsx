"use client";

import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  useDialog,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { XIcon } from "lucide-react";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { removeInstanceLicenseAction } from "../actions";

export function RemoveLicenseButton() {
  const dialog = useDialog();
  const removeInstanceLicense = useSafeAction(removeInstanceLicenseAction);
  return (
    <Dialog {...dialog.dialogProps}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button variant="ghost" onClick={() => dialog.trigger()} />
              }
            >
              <XIcon data-icon="inline-start" />
              <span className="sr-only">
                <Trans i18nKey="removeLicense" defaults="Remove license" />
              </span>
            </DialogTrigger>
          }
        />
        <TooltipContent>
          <Trans i18nKey="removeLicense" defaults="Remove license" />
        </TooltipContent>
      </Tooltip>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="removeLicense" defaults="Remove license" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="removeLicenseDescription"
              defaults="Are you sure you want to remove this license?"
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          <DialogClose
            render={<Button variant="destructive" />}
            disabled={removeInstanceLicense.isPending}
            onClick={() => {
              toast.promise(removeInstanceLicense.executeOrThrow(), {
                loading: <Trans i18nKey="loading" defaults="Loading..." />,
                success: (
                  <Trans i18nKey="licenseRemoved" defaults="License removed" />
                ),
              });
            }}
          >
            <Trans i18nKey="removeLicense" defaults="Remove license" />
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
