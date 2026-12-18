"use client";

import { cn } from "@rallly/ui";
import React from "react";
import { useTranslation } from "@/i18n/client";

/**
 * A note or comment as a chat bubble, clamped to three lines with a toggle.
 */
export function ChatBubble({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [clamped, setClamped] = React.useState(false);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    // Re-measured on resize: a note clamped at one width may fit at another.
    const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <blockquote className="flex w-fit max-w-prose flex-col items-start gap-1 rounded-2xl rounded-tl-sm border border-primary/30 bg-primary/10 px-3 py-2 text-[color-mix(in_oklab,var(--color-primary)_30%,var(--color-foreground))] dark:border-primary/40 dark:bg-primary/20">
      <p
        ref={ref}
        className={cn(
          "wrap-break-word whitespace-pre-line text-pretty",
          // Expanded, the text scrolls within --chat-bubble-max-height when a
          // surface sets it, and the toggle below stays in view.
          expanded
            ? "max-h-(--chat-bubble-max-height) overflow-y-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            : "line-clamp-3",
        )}
        // While expanded, `clamped` means the text overflows its cap and
        // scrolls, so it takes focus for keyboard scrolling.
        {...(expanded && clamped
          ? {
              tabIndex: 0,
              role: "region",
              "aria-label": t("chatBubbleFullText", {
                defaultValue: "Full text",
              }),
            }
          : {})}
      >
        {children}
      </p>
      {expanded || clamped ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? t("showLess", { defaultValue: "Show less" })
            : t("showMore", { defaultValue: "Show more" })}
        </button>
      ) : null}
    </blockquote>
  );
}
