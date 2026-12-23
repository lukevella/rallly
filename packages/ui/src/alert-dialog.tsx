"use client";

import * as AlertDialogPrimitive from "@ui-sdk/react/alert-dialog";
import type { VariantProps } from "class-variance-authority";
import React from "react";
import { DialogFooter, DialogHeader } from "./dialog";
import { dialogClassNames, dialogVariants } from "./dialog-variants";
import { cn } from "./lib/utils";
import { PopupContainer } from "./popup-layer";

export type AlertDialogProps = Omit<
  AlertDialogPrimitive.AlertDialogProps,
  "onOpenChange"
> & {
  onOpenChange?: (open: boolean) => void;
};

/**
 * Asks someone to confirm an action. Every answer is an `AlertDialogClose`, so
 * the dialog closes at once and a toast reports the action's progress. Put
 * Cancel first: it takes focus. Use `Dialog` when the answer needs input or
 * can lead to another question.
 */
function AlertDialog(props: AlertDialogProps) {
  return (
    <AlertDialogPrimitive.AlertDialog
      // In <body>, so the page's styles, forms and links don't contain it.
      container={typeof document === "undefined" ? undefined : document.body}
      {...props}
    />
  );
}

const AlertDialogTrigger = AlertDialogPrimitive.AlertDialogTrigger;

const AlertDialogClose = AlertDialogPrimitive.AlertDialogClose;

function AlertDialogContent({
  className,
  children,
  size = "md",
  ...props
}: Omit<
  React.ComponentProps<typeof AlertDialogPrimitive.AlertDialogContent>,
  "children"
> &
  VariantProps<typeof dialogVariants> & { children?: React.ReactNode }) {
  const [popupTrigger, setPopupTrigger] = React.useState<HTMLElement | null>(
    null,
  );
  return (
    <>
      <AlertDialogPrimitive.AlertDialogBackdrop
        className={dialogClassNames.overlay}
      />
      <AlertDialogPrimitive.AlertDialogContent
        className={cn(
          dialogVariants({ size }),
          "fixed inset-0 m-auto h-fit max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] text-foreground",
          className,
        )}
        finalFocus={popupTrigger ?? "trigger"}
        {...props}
      >
        <PopupContainer onOpen={setPopupTrigger}>
          <div
            data-slot="dialog-scroller"
            className="grid gap-4 overflow-y-auto p-4"
          >
            {children}
          </div>
        </PopupContainer>
      </AlertDialogPrimitive.AlertDialogContent>
    </>
  );
}

const AlertDialogHeader = DialogHeader;

const AlertDialogFooter = DialogFooter;

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.AlertDialogTitle>) {
  return (
    <AlertDialogPrimitive.AlertDialogTitle
      className={cn(dialogClassNames.title, className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.AlertDialogDescription>) {
  return (
    <AlertDialogPrimitive.AlertDialogDescription
      className={cn(dialogClassNames.description, className)}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
};
