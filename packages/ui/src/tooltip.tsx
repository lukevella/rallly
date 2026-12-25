"use client";

import * as TooltipPrimitive from "@ui-sdk/react/tooltip";
import * as React from "react";

import { cn } from "./lib/utils";

type TooltipDelays = Pick<
  TooltipPrimitive.TooltipProps,
  "delay" | "closeDelay"
>;

const TooltipDelayContext = React.createContext<TooltipDelays>({});

const TooltipMountedContext = React.createContext(false);

/** Sets the delays of the tooltips inside it that don't set their own. */
function TooltipProvider({
  delay,
  closeDelay,
  children,
}: TooltipDelays & { children?: React.ReactNode }) {
  const delays = React.useMemo(
    () => ({ delay, closeDelay }),
    [delay, closeDelay],
  );
  return (
    <TooltipDelayContext.Provider value={delays}>
      {children}
    </TooltipDelayContext.Provider>
  );
}

/**
 * A short hint for a control. Its trigger needs a name of its own, like an
 * `aria-label`, because the content is only in the page while it's open.
 * ui-sdk would keep it there hidden, which is a lot of elements for a table
 * with a tooltip in every cell.
 */
function Tooltip({
  open,
  defaultOpen,
  onOpenChange,
  onOpenChangeComplete,
  children,
  ...props
}: TooltipPrimitive.TooltipProps) {
  const delays = React.useContext(TooltipDelayContext);
  const [mounted, setMounted] = React.useState(Boolean(defaultOpen));
  return (
    <TooltipPrimitive.Tooltip
      {...delays}
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(next, details) => {
        onOpenChange?.(next, details);
        if (next && !details.canceled) {
          setMounted(true);
        }
      }}
      onOpenChangeComplete={(next) => {
        onOpenChangeComplete?.(next);
        if (!next) {
          setMounted(false);
        }
      }}
      {...props}
    >
      <TooltipMountedContext.Provider value={Boolean(open) || mounted}>
        {children}
      </TooltipMountedContext.Provider>
    </TooltipPrimitive.Tooltip>
  );
}

const TooltipTrigger = TooltipPrimitive.TooltipTrigger;

function TooltipContent({
  className,
  side = "bottom",
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.TooltipContent>) {
  const mounted = React.useContext(TooltipMountedContext);
  if (!mounted) {
    return null;
  }
  return (
    <TooltipPrimitive.TooltipContent
      // In <body>, so the trigger's parent doesn't style or contain it.
      container={typeof document === "undefined" ? undefined : document.body}
      side={side}
      className={cn(
        "overflow-hidden rounded-md bg-gray-800 px-2 py-1.5 text-gray-50 text-sm shadow-2xs",
        className,
      )}
      {...props}
    />
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
