"use client";

import React from "react";
import { AccessibleBallot } from "@/features/poll/invite/components/accessible-ballot";
import type { Ballot } from "@/features/poll/invite/types";
import type { PollDetails } from "@/features/poll/types";
import { useTranslation } from "@/i18n/client";
import { DeviceDateTimeProvider } from "@/lib/datetime/device";
import type { TimeFormat } from "@/lib/datetime/types";

/**
 * The invite page as participants see it, shrunk to fit a thumbnail. The real
 * ballot renders inert inside, so it can't be focused or answered; the
 * thumbnail itself opens the page in a new tab.
 */
export function InvitePagePreview({
  poll,
  ballot,
  inviteLink,
  dateTime,
}: {
  poll: PollDetails;
  ballot: Ballot;
  inviteLink: string;
  /** The device settings the invite page itself would read. */
  dateTime: {
    locale: string;
    timeZone?: string;
    timeFormat?: TimeFormat;
    weekStart?: number;
  };
}) {
  const { t } = useTranslation();
  const boxRef = React.useRef<HTMLAnchorElement>(null);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const [fit, setFit] = React.useState<{
    scale: number;
    height: number;
  } | null>(null);

  // The ballot sizes itself to the viewport, so its size is measured rather
  // than assumed. The thumbnail keeps a fixed width and takes the page's
  // proportions, so the padding around it is even on every side. Layout sizes
  // ignore the transform, so this never loops.
  React.useLayoutEffect(() => {
    const box = boxRef.current;
    const frame = frameRef.current;
    if (!box || !frame) {
      return;
    }
    const measure = () => {
      // Hidden below lg, where there is nothing to measure.
      if (frame.offsetWidth === 0) {
        setFit(null);
        return;
      }
      const scale = box.clientWidth / frame.offsetWidth;
      setFit({ scale, height: frame.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  return (
    <a
      ref={boxRef}
      href={inviteLink}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("invitePagePreviewOpen", {
        defaultValue: "Open the invite page",
      })}
      style={{ height: fit?.height }}
      className="relative block h-44 w-64 shrink-0 overflow-hidden rounded-lg bg-gray-100 ring-1 ring-button-outline ring-inset focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 max-lg:hidden dark:bg-gray-900"
    >
      <div
        ref={frameRef}
        inert
        // A picture of the page: its headings and controls aren't this one's.
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 w-max select-none p-8 [&_*::-webkit-scrollbar]:hidden [&_*]:[scrollbar-width:none]"
        style={{
          transform: `translate(-50%, -50%) scale(${fit?.scale ?? 0})`,
          visibility: fit === null ? "hidden" : undefined,
        }}
      >
        <div
          data-invite-card
          className="overflow-hidden rounded-2xl border bg-card shadow-xs"
        >
          <DeviceDateTimeProvider {...dateTime}>
            <AccessibleBallot
              poll={poll}
              ballot={ballot}
              lockup={null}
              description={null}
              showCreatePollPrompt={false}
            />
          </DeviceDateTimeProvider>
        </div>
      </div>
    </a>
  );
}
