"use client";

import { Button } from "@rallly/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@rallly/ui/popover";
import React from "react";
import { UsageDonut } from "@/components/usage-donut";
import { showPayWall } from "@/features/billing/client";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import { Trans } from "@/i18n/client";

// Share of the allowance used from which the ring turns amber.
const NEAR_LIMIT_SHARE = 0.9;

/**
 * How many free email invites are left. Only free spaces have an allowance,
 * so the popover offers Pro's unlimited invites.
 */
export function InviteEmailUsage({ usage }: { usage: EmailInviteUsage }) {
  const [open, setOpen] = React.useState(false);
  const remaining = Math.max(usage.limit - usage.used, 0);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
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
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-4">
        <div className="space-y-1">
          <PopoverTitle>
            <Trans
              i18nKey="inviteEmailUsageFreeDetail"
              defaults="{remaining, number} of {limit, number} free invites left"
              values={{ remaining, limit: usage.limit }}
            />
          </PopoverTitle>
          <PopoverDescription>
            <Trans
              i18nKey="inviteEmailUsageUpgradeSpace"
              defaults="Upgrade this space to Pro for unlimited email invites."
            />
          </PopoverDescription>
        </div>
        <Button
          size="sm"
          className="self-start"
          onClick={() => {
            setOpen(false);
            showPayWall({ from: "invite-usage-meter" });
          }}
        >
          <Trans i18nKey="upgradeToPro" defaults="Upgrade to Pro" />
        </Button>
      </PopoverContent>
    </Popover>
  );
}
