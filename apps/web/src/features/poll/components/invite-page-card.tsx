"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import copy from "copy-to-clipboard";
import { CheckIcon, CopyIcon } from "lucide-react";
import React from "react";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * The invite page preview beside the invite link, its copy button and the
 * event facts. The surface (border, padding, background) comes from
 * `className`, so it can sit on a page or inside a dialog.
 */
export function InvitePageCard({
  inviteLink,
  actions,
  preview,
  details,
  className,
}: {
  inviteLink: string;
  actions: React.ReactNode;
  preview?: React.ReactNode;
  details?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="card"
      className={cn("flex items-stretch gap-6 *:[--card:inherit]", className)}
    >
      {preview}
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <div className="text-sm">
          <p className="text-muted-foreground">
            <Trans i18nKey="invitePage" defaults="Invite page" />
          </p>
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <a
              href={inviteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate hover:underline"
            >
              {inviteLink.replace(/^https?:\/\//, "")}
            </a>
            {/* Pulled into the line's height, so the link spaces like the facts. */}
            <div className="-my-1 flex shrink-0 items-center gap-2">
              {actions}
            </div>
          </div>
        </div>
        {details}
      </div>
    </div>
  );
}

/** An icon button; its tooltip reads Copied for two seconds after a copy. */
export function CopyInviteLinkButton({
  inviteLink,
  onCopy,
}: {
  inviteLink: string;
  onCopy?: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = React.useState(false);
  const timeout = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("copyInviteLink", {
              defaultValue: "Copy invite link",
            })}
            onClick={() => {
              if (copy(inviteLink)) {
                onCopy?.();
                setCopied(true);
                clearTimeout(timeout.current);
                timeout.current = setTimeout(() => setCopied(false), 2000);
              }
            }}
          />
        }
      >
        {copied ? (
          <CheckIcon aria-hidden="true" />
        ) : (
          <CopyIcon aria-hidden="true" />
        )}
        {/* The aria-label names the button, so the copy is announced here. */}
        <span className="sr-only" aria-live="polite">
          {copied ? t("linkCopied", { defaultValue: "Link copied" }) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {copied ? (
          <Trans i18nKey="copied" defaults="Copied" />
        ) : (
          <Trans i18nKey="copyInviteLink" defaults="Copy invite link" />
        )}
      </TooltipContent>
    </Tooltip>
  );
}
