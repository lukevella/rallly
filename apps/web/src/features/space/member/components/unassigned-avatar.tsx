"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { UserXIcon } from "lucide-react";
import { Trans } from "@/i18n/client";

/** Stands where a member's avatar goes in a list row nobody is assigned to. */
export function UnassignedAvatar() {
  return (
    <Tooltip>
      <TooltipTrigger className="relative z-10 flex size-6 items-center justify-center rounded-full border border-dashed text-muted-foreground">
        <UserXIcon aria-hidden className="size-3.5" />
        <span className="sr-only">
          <Trans i18nKey="unassigned" defaults="Unassigned" />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <Trans i18nKey="unassigned" defaults="Unassigned" />
      </TooltipContent>
    </Tooltip>
  );
}
