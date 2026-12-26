"use client";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@rallly/ui/alert-dialog";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { XIcon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { removeInstanceLicenseAction } from "../actions";

export function RemoveLicenseButton() {
  const { t } = useTranslation();
  const dialog = useDialog();
  const removeInstanceLicense = useSafeAction(removeInstanceLicenseAction);
  return (
    <AlertDialog {...dialog.dialogProps}>
      <Tooltip>
        <TooltipTrigger
          render={
            <AlertDialogTrigger render={<Button variant="ghost" />}>
              <XIcon data-icon="inline-start" />
              <span className="sr-only">
                <Trans i18nKey="removeLicense" defaults="Remove license" />
              </span>
            </AlertDialogTrigger>
          }
        />
        <TooltipContent>
          <Trans i18nKey="removeLicense" defaults="Remove license" />
        </TooltipContent>
      </Tooltip>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey="removeLicense" defaults="Remove license" />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey="removeLicenseDescription"
              defaults="Are you sure you want to remove this license?"
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="destructive" />}
            disabled={removeInstanceLicense.isPending}
            onClick={() => {
              toast.promise(removeInstanceLicense.executeOrThrow(), {
                loading: t("loading", { defaultValue: "Loading..." }),
                success: t("licenseRemoved", {
                  defaultValue: "License removed",
                }),
              });
            }}
          >
            <Trans i18nKey="removeLicense" defaults="Remove license" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
