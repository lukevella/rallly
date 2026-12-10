"use client";

import { cn } from "@rallly/ui";
import { VoteIcon } from "@rallly/ui/vote-icon";
import { CalendarIcon } from "lucide-react";
import { useTranslation } from "@/i18n/client";

function Bar({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "h-1 shrink-0 rounded-full bg-foreground/10 dark:bg-foreground/15",
        className,
      )}
    />
  );
}

/**
 * The days the sketch shows, as the number of times under each. More than
 * fit, so the list runs under the bottom edge as it does on the page.
 */
const days = [1, 2, 2, 2];

/**
 * A sketch of the invite page, laid out like it: the details
 * in the sidebar, and the times grouped by day beside them. Drawn at its own
 * size so it stays sharp. It opens the page in a new tab.
 */
export function InvitePagePreview({ inviteLink }: { inviteLink: string }) {
  const { t } = useTranslation();

  return (
    <a
      href={inviteLink}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("invitePagePreviewOpen", {
        defaultValue: "Open the invite page",
      })}
      // As tall as the details beside it; the sketch runs off the bottom edge,
      // so any height crops it cleanly. The outline sits above the sketch.
      className="relative block min-h-28 w-72 shrink-0 select-none overflow-hidden rounded-lg bg-gray-100 after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:ring-1 after:ring-button-outline after:ring-inset focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 max-lg:hidden dark:bg-gray-900"
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-4 top-4 -bottom-2 flex overflow-hidden rounded-lg border bg-card shadow-xs"
      >
        <div className="flex w-[38%] flex-col gap-3 p-3">
          <div className="flex flex-col gap-1.5">
            <Bar className="mb-1 h-1.5 w-4/5 bg-foreground/20 dark:bg-foreground/25" />
            <Bar className="w-full" />
            <Bar className="w-4/5" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Bar className="w-1/2" />
            <Bar className="w-2/5" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Bar className="w-3/5" />
            {(["yes", "ifNeedBe", "no"] as const).map((type) => (
              <div key={type} className="flex items-center gap-1">
                <VoteIcon type={type} className="size-2" />
                <Bar className="w-1/3" />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <Bar className="w-1/2" />
            <div className="flex items-center gap-1">
              <div className="size-2 shrink-0 rounded-full bg-foreground/10 dark:bg-foreground/15" />
              <Bar className="w-1/2" />
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col border-l">
          <div className="flex h-6 shrink-0 items-center gap-1 border-b px-2.5">
            <CalendarIcon className="size-2.5 text-muted-foreground" />
            <Bar className="w-14 bg-foreground/20 dark:bg-foreground/25" />
          </div>
          <div className="flex flex-col gap-2.5 p-2.5">
            {days.map((times, day) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sketch
              <div key={day} className="flex flex-col gap-1">
                <Bar className="w-12" />
                {Array.from({ length: times }, (_, time) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sketch
                    key={time}
                    className="flex h-4 items-center gap-1.5 rounded border px-1.5"
                  >
                    <div className="size-1.5 shrink-0 rounded-full border border-foreground/25" />
                    <Bar className="w-6" />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="absolute right-2.5 bottom-4 h-3.5 w-11 rounded bg-primary" />
        </div>
      </div>
    </a>
  );
}
