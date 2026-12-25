"use client";

import { Trans } from "@/i18n/client";
import { useDateTime } from "@/lib/datetime/client";
import { useHydrated } from "@/lib/datetime/use-hydrated";

export function RelativeDate({ date }: { date: Date }) {
  const hydrated = useHydrated();
  const { toRelativeTime } = useDateTime();

  // The age depends on the clock, so the server's text can differ from the
  // browser's. A mismatch makes React rebuild the page and drop typed input.
  if (!hydrated) {
    return <>&nbsp;</>;
  }

  return (
    <Trans
      i18nKey="createdTime"
      defaults="Created {relativeTime}"
      values={{ relativeTime: toRelativeTime(date) }}
    />
  );
}
