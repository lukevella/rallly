"use client";

import * as SheetPrimitive from "@ui-sdk/react/dialog";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import {
  ChevronsDownIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  ChevronsUpIcon,
} from "lucide-react";
import * as React from "react";
import { Button } from "./button";
import { cn } from "./lib/utils";
import { PopupContainer } from "./popup-layer";

function Sheet(props: SheetPrimitive.DialogProps) {
  return (
    <SheetPrimitive.Dialog
      // In <body>, so the page's styles, forms and links don't contain it.
      container={typeof document === "undefined" ? undefined : document.body}
      {...props}
    />
  );
}

const SheetTrigger = SheetPrimitive.DialogTrigger;
const SheetClose = SheetPrimitive.DialogClose;

// Points the way the sheet slides out when it closes.
const closeIcons = {
  top: ChevronsUpIcon,
  bottom: ChevronsDownIcon,
  left: ChevronsLeftIcon,
  right: ChevronsRightIcon,
};

function SheetCloseButton({
  side = "right",
  label = "Close",
  className,
}: {
  side?: keyof typeof closeIcons | null;
  label?: string;
  className?: string;
}) {
  const CloseIcon = closeIcons[side ?? "right"];
  return (
    <SheetPrimitive.DialogClose
      render={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className={className}
        />
      }
    >
      <CloseIcon />
    </SheetPrimitive.DialogClose>
  );
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogBackdrop>) {
  return (
    <SheetPrimitive.DialogBackdrop
      className={cn(
        "data-ending-style:fade-out-0 data-open:fade-in-0 fixed inset-0 z-50 data-ending-style:animate-out data-open:animate-in",
        className,
      )}
      {...props}
    />
  );
}

const sheetVariants = cva(
  // z-50 is for session replays; see dialogClassNames.
  "fixed z-50 m-0 flex max-h-none flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 transition ease-in-out [--card:inherit] data-ending-style:animate-out data-open:animate-in data-ending-style:duration-200 data-open:duration-200",
  {
    variants: {
      side: {
        top: "data-ending-style:slide-out-to-top data-open:slide-in-from-top inset-x-2 top-2",
        bottom:
          "data-ending-style:slide-out-to-bottom data-open:slide-in-from-bottom inset-x-2 bottom-2",
        left: "data-ending-style:slide-out-to-left data-open:slide-in-from-left inset-y-2 left-2 w-[calc(100%-1rem)] sm:max-w-sm",
        right:
          "data-ending-style:slide-out-to-right data-open:slide-in-from-right inset-y-2 right-2 w-[calc(100%-1rem)] sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

function SheetContent({
  side = "right",
  className,
  children,
  showCloseButton = true,
  closeLabel,
  ...props
}: Omit<React.ComponentProps<typeof SheetPrimitive.DialogContent>, "children"> &
  VariantProps<typeof sheetVariants> & {
    children?: React.ReactNode;
    /** Off when the sheet has no header, such as the mobile sidebar. */
    showCloseButton?: boolean;
    /** Translated name for the close button. */
    closeLabel?: string;
  }) {
  const [popupTrigger, setPopupTrigger] = React.useState<HTMLElement | null>(
    null,
  );
  return (
    <>
      <SheetOverlay />
      <SheetPrimitive.DialogContent
        className={cn(sheetVariants({ side }), className)}
        finalFocus={popupTrigger ?? "trigger"}
        {...props}
      >
        <PopupContainer onOpen={setPopupTrigger}>{children}</PopupContainer>
        {showCloseButton ? (
          // Centred in the header bar, whose end padding leaves room for it.
          <SheetCloseButton
            side={side}
            label={closeLabel}
            className="absolute top-3.5 right-3.5"
          />
        ) : null}
      </SheetPrimitive.DialogContent>
    </>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        "flex h-14 shrink-0 items-center justify-between gap-3 border-b ps-6 pe-14 text-left",
        className,
      )}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
        className,
      )}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogTitle>) {
  return (
    <SheetPrimitive.DialogTitle
      className={cn(
        "min-w-0 truncate font-medium text-base text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogDescription>) {
  return (
    <SheetPrimitive.DialogDescription
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetTitle,
  SheetTrigger,
};
