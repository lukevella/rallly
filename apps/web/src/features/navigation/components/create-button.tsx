"use client";

import { buttonVariants, cn } from "@rallly/ui";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { PlusIcon } from "lucide-react";
import { Link } from "@/components/link";
import { Trans, useTranslation } from "@/i18n/client";

// The app-wide create action. Ghost matches SearchButton beside it in the
// sidebar; primary is the page header's call to action on phones. Polls are
// the only type today; this becomes a menu trigger once there is a choice.
export function CreateButton({
  className,
  variant = "ghost",
}: {
  className?: string;
  variant?: "ghost" | "primary";
}) {
  const { t } = useTranslation();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            href="/new"
            aria-label={t("create", { defaultValue: "Create" })}
            className={buttonVariants({
              variant,
              size: "icon",
              className: cn(variant === "ghost" && "rounded-full", className),
            })}
          />
        }
      >
        <PlusIcon />
      </TooltipTrigger>
      <TooltipContent>
        <Trans i18nKey="create" defaults="Create" />
      </TooltipContent>
    </Tooltip>
  );
}
