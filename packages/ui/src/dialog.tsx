"use client";

import * as DialogPrimitive from "@ui-sdk/react/dialog";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import { XIcon } from "lucide-react";
import React from "react";
import { buttonVariants } from "./button-variants";
import { cn } from "./lib/utils";
import { PopupContainer } from "./popup-layer";

export type DialogProps = Omit<DialogPrimitive.DialogProps, "onOpenChange"> & {
  onOpenChange?: (open: boolean) => void;
};

const DialogPendingContext = React.createContext<{
  pending: boolean;
  setPending: (pending: boolean) => void;
}>({ pending: false, setPending: () => {} });

function Dialog({ onOpenChange, ...props }: DialogPrimitive.DialogProps) {
  const [pending, setPending] = React.useState(false);
  const context = React.useMemo(() => ({ pending, setPending }), [pending]);
  return (
    <DialogPendingContext.Provider value={context}>
      <DialogPrimitive.Dialog
        // In <body>, so the page's styles, forms and links don't contain it.
        container={typeof document === "undefined" ? undefined : document.body}
        onOpenChange={(open, details) => {
          if (!open && pending) {
            details.cancel();
            return;
          }
          onOpenChange?.(open, details);
        }}
        {...props}
      />
    </DialogPendingContext.Provider>
  );
}

/**
 * Refuses every way to close the dialog around it while a form submits: a
 * server action can't be canceled, and its late result would land in a later
 * opening. Changing the dialog's `open` prop still closes it.
 */
function DialogPending({ when }: { when: boolean }) {
  const { setPending } = React.useContext(DialogPendingContext);
  React.useLayoutEffect(() => {
    if (when) {
      setPending(true);
      return () => setPending(false);
    }
  }, [when, setPending]);
  return null;
}

const DialogTrigger = DialogPrimitive.DialogTrigger;

function DialogClose({
  disabled,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogClose>) {
  const { pending } = React.useContext(DialogPendingContext);
  return (
    <DialogPrimitive.DialogClose disabled={disabled || pending} {...props} />
  );
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogBackdrop>) {
  return (
    <DialogPrimitive.DialogBackdrop
      className={cn(
        "data-ending-style:fade-out-0 data-open:fade-in-0 fixed inset-0 backdrop-blur-xs data-ending-style:animate-out data-open:animate-in",
        className,
      )}
      {...props}
    />
  );
}

const dialogVariants = cva(
  cn(
    "data-ending-style:fade-out-0 data-open:fade-in-0 data-ending-style:zoom-out-95 data-open:zoom-in-95 relative my-auto flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-popover-border bg-popover shadow-lg outline-none duration-200 data-ending-style:animate-out data-open:animate-in",
  ),
  {
    variants: {
      size: {
        sm: "sm:max-w-sm",
        md: "sm:max-w-md",
        lg: "sm:max-w-lg",
        xl: "sm:max-w-xl",
        "2xl": "sm:max-w-2xl",
        "3xl": "sm:max-w-3xl",
        "4xl": "sm:max-w-4xl",
        "5xl": "sm:max-w-5xl",
        "6xl": "sm:max-w-6xl",
        "7xl": "sm:max-w-7xl",
      },
    },
  },
);

function DialogContent({
  className,
  children,
  showCloseButton = true,
  size = "md",
  ...props
}: Omit<
  React.ComponentProps<typeof DialogPrimitive.DialogContent>,
  "children"
> &
  VariantProps<typeof dialogVariants> & {
    children?: React.ReactNode;
    showCloseButton?: boolean;
  }) {
  const [popupTrigger, setPopupTrigger] = React.useState<HTMLElement | null>(
    null,
  );
  return (
    <>
      <DialogOverlay />
      {/* A dialog taller than the screen scrolls as one card inside the
          viewport rather than scrolling its own content. */}
      <DialogPrimitive.DialogViewport className="fixed inset-0 flex size-full max-h-none max-w-none flex-col items-center overflow-y-auto overscroll-contain p-4 text-foreground">
        <DialogPrimitive.DialogContent
          className={cn(dialogVariants({ size }), className)}
          data-close-button={showCloseButton ? "" : undefined}
          finalFocus={popupTrigger ?? "trigger"}
          {...props}
        >
          <PopupContainer onOpen={setPopupTrigger}>
            <div data-slot="dialog-scroller" className="grid gap-4 p-4">
              {children}
            </div>
          </PopupContainer>
          {showCloseButton && (
            <DialogClose
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "absolute top-3.5 right-3.5 z-20 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
              )}
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogClose>
          )}
        </DialogPrimitive.DialogContent>
      </DialogPrimitive.DialogViewport>
    </>
  );
}

/**
 * Close button for dialogs that show none, such as command menus. Screen
 * readers can always reach it, and it becomes visible on keyboard focus.
 */
function DialogHiddenClose() {
  return (
    <DialogClose
      className={cn(
        buttonVariants({ variant: "ghost", size: "icon-sm" }),
        "not-focus-visible:sr-only absolute top-2 right-2 z-20 bg-popover focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
      )}
    >
      <XIcon />
      <span className="sr-only">Close</span>
    </DialogClose>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "grid gap-1",
        // Only the first row sits beside the close button.
        "dialog-edge:in-data-close-button:*:first:pr-9",
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        "dialog-edge:-mx-4 dialog-edge:mt-2 dialog-edge:-mb-4 dialog-edge:border-popover-border dialog-edge:border-t dialog-edge:bg-card dialog-edge:px-4 dialog-edge:py-3",
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogTitle>) {
  return (
    <DialogPrimitive.DialogTitle
      className={cn(
        "font-medium text-base text-foreground tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogDescription>) {
  return (
    <DialogPrimitive.DialogDescription
      className={cn(
        "text-pretty text-muted-foreground text-sm leading-normal",
        className,
      )}
      {...props}
    />
  );
}

function useDialog() {
  const [isOpen, setIsOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  function trigger() {
    setIsOpen(true);
  }

  function dismiss() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  return {
    triggerProps: {
      ref: triggerRef,
      onClick: trigger,
    },
    dialogProps: {
      open: isOpen,
      onOpenChange: (open: boolean) => {
        if (open) trigger();
        else dismiss();
      },
    },
    trigger,
    dismiss,
  };
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogHiddenClose,
  DialogOverlay,
  DialogPending,
  DialogTitle,
  DialogTrigger,
  useDialog,
};
