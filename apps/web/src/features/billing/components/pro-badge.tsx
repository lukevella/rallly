"use client";

import { cn } from "@rallly/ui";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { LockIcon } from "lucide-react";

import { useTranslation } from "@/i18n/client";

/**
 * Marks a feature the space unlocks by upgrading to Pro. An image rather than
 * a button, because it also sits inside menu items, labels and buttons.
 */
export const ProBadge = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const label = t("proBadgeUnlock", { defaultValue: "Unlock with Rallly Pro" });
  return (
    <Tooltip delay={0}>
      <TooltipTrigger
        render={<span role="img" aria-label={label} />}
        className={cn(
          "inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary",
          className,
        )}
      >
        <LockIcon aria-hidden="true" className="size-3 text-current" />
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
};
