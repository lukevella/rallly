"use client";

import { UsageDonut } from "@/components/usage-donut";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import { Trans } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { formatDate } from "@/lib/datetime/format";

// Share of the allowance used from which the ring turns amber.
const NEAR_LIMIT_SHARE = 0.9;

/** How many email invites the space has left this month, and when it resets. */
export function InviteEmailUsage({ usage }: { usage: EmailInviteUsage }) {
  const { locale } = useDateTimeConfig();
  const remaining = Math.max(usage.limit - usage.used, 0);
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-sm">
      <UsageDonut
        value={usage.used / usage.limit}
        isAtLimit={remaining === 0}
        isNearLimit={usage.used / usage.limit >= NEAR_LIMIT_SHARE}
      />
      <span className="font-medium text-foreground tabular-nums">
        <Trans
          i18nKey="inviteEmailUsageRemaining"
          defaults="{remaining, number} of {limit, number} invites left"
          values={{ remaining, limit: usage.limit }}
        />
      </span>
      <span aria-hidden="true">·</span>
      <span>
        <Trans
          i18nKey="inviteEmailUsageResets"
          defaults="Resets {date}"
          // The month turns over at midnight UTC.
          values={{
            date: formatDate(usage.resetsAt, { preset: "monthDay", locale }),
          }}
        />
      </span>
    </p>
  );
}
