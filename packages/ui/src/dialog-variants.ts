import { cva } from "class-variance-authority";

/**
 * The look that `Dialog` and `AlertDialog` share.
 *
 * The browser ignores the z-50 on the overlay and viewport, which are in the
 * top layer. Session replays need it: PostHog doesn't record that a popover is
 * in the top layer, so a replay stacks these by z-index like the page around
 * them.
 */
export const dialogClassNames = {
  overlay:
    "data-ending-style:fade-out-0 data-open:fade-in-0 fixed inset-0 z-50 backdrop-blur-xs data-ending-style:animate-out data-open:animate-in",
  // A dialog taller than the screen scrolls as one card inside the viewport
  // rather than scrolling its own content.
  viewport:
    "fixed inset-0 z-50 flex size-full max-h-none max-w-none flex-col items-center overflow-y-auto overscroll-contain p-4 text-foreground",
  title: "font-medium text-base text-foreground tracking-tight",
  description: "text-pretty text-muted-foreground text-sm leading-normal",
};

export const dialogVariants = cva(
  "data-ending-style:fade-out-0 data-open:fade-in-0 data-ending-style:zoom-out-95 data-open:zoom-in-95 relative my-auto flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-popover-border bg-popover shadow-lg outline-none duration-200 data-ending-style:animate-out data-open:animate-in",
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
