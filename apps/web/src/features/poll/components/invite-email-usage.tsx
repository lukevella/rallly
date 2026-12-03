"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { UsageDonut } from "@/components/usage-donut";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import { Trans } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { formatDate } from "@/lib/datetime/format";

// Share of the allowance used from which the ring turns amber.
const NEAR_LIMIT_SHARE = 0.9;

/**
 * How many email invites the space has left this month. The allowance and
 * when it resets are in the tooltip.
 */
export function InviteEmailUsage({ usage }: { usage: EmailInviteUsage }) {
  const { locale } = useDateTimeConfig();
  const remaining = Math.max(usage.limit - usage.used, 0);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-md px-1.5 py-1 font-normal text-muted-foreground text-sm tabular-nums hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          />
        }
      >
        <UsageDonut
          value={usage.used / usage.limit}
          isAtLimit={remaining === 0}
          isNearLimit={usage.used / usage.limit >= NEAR_LIMIT_SHARE}
        />
        <Trans
          i18nKey="inviteEmailUsageLeft"
          defaults="{remaining, plural, one {# invite left} other {# invites left}}"
          values={{ remaining }}
        />
      </TooltipTrigger>
      <TooltipContent>
        <p>
          <Trans
            i18nKey="inviteEmailUsageDetail"
            defaults="{remaining, number} of {limit, number} invites left this month"
            values={{ remaining, limit: usage.limit }}
          />
        </p>
        <p className="opacity-70">
          <Trans
            i18nKey="inviteEmailUsageResets"
            defaults="Resets {date}"
            // The month turns over at midnight UTC.
            values={{
              date: formatDate(usage.resetsAt, { preset: "monthDay", locale }),
            }}
          />
        </p>
      </TooltipContent>
    </Tooltip>
  );
}
