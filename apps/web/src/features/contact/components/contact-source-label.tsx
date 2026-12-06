"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import {
  MailIcon,
  MessageSquareReplyIcon,
  UploadIcon,
  UserPenIcon,
} from "lucide-react";
import { Trans } from "@/i18n/client";
import type { ContactSource } from "../types";

export function ContactSourceLabel({ source }: { source: ContactSource }) {
  switch (source) {
    case "manual":
      return <Trans i18nKey="contactSourceManual" defaults="Manual" />;
    case "invite":
      return <Trans i18nKey="contactSourceInvite" defaults="Invite" />;
    case "response":
      return <Trans i18nKey="contactSourceResponse" defaults="Response" />;
    case "import":
      return <Trans i18nKey="contactSourceImport" defaults="Import" />;
  }
}

export function ContactSourceIcon({
  source,
  className,
}: {
  source: ContactSource;
  className?: string;
}) {
  switch (source) {
    case "manual":
      return <UserPenIcon aria-hidden className={className} />;
    case "invite":
      return <MailIcon aria-hidden className={className} />;
    case "response":
      return <MessageSquareReplyIcon aria-hidden className={className} />;
    case "import":
      return <UploadIcon aria-hidden className={className} />;
  }
}

/** The source as an icon, named by a tooltip and for screen readers. */
export function ContactSourceBadge({ source }: { source: ContactSource }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex size-6 items-center justify-center" />
        }
      >
        <ContactSourceIcon source={source} className="size-4" />
        <span className="sr-only">
          <ContactSourceLabel source={source} />
        </span>
      </TooltipTrigger>
      <TooltipContent className="text-xs">
        <ContactSourceLabel source={source} />
      </TooltipContent>
    </Tooltip>
  );
}
