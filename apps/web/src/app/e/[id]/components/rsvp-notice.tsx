import {
  BanIcon,
  CircleCheckIcon,
  ClockIcon,
  LockIcon,
  UsersIcon,
} from "lucide-react";
import { Trans } from "@/i18n/client";

function Notice({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <p className="font-medium text-foreground text-sm">{children}</p>
    </div>
  );
}

export function RsvpNotice({
  variant,
}: {
  variant: "canceled" | "ended" | "inProgress" | "closed" | "full";
}) {
  switch (variant) {
    case "canceled":
      return (
        <Notice icon={<BanIcon className="size-5" />}>
          <Trans i18nKey="rsvpNoticeCanceled" defaults="Event canceled" />
        </Notice>
      );
    case "ended":
      return (
        <Notice icon={<CircleCheckIcon className="size-5" />}>
          <Trans i18nKey="rsvpNoticeEnded" defaults="Event ended" />
        </Notice>
      );
    case "inProgress":
      return (
        <Notice icon={<ClockIcon className="size-5" />}>
          <Trans i18nKey="rsvpNoticeInProgress" defaults="Event in progress" />
        </Notice>
      );
    case "closed":
      return (
        <Notice icon={<LockIcon className="size-5" />}>
          <Trans i18nKey="rsvpNoticeClosed" defaults="Registration closed" />
        </Notice>
      );
    case "full":
      return (
        <Notice icon={<UsersIcon className="size-5" />}>
          <Trans i18nKey="rsvpNoticeFull" defaults="Event full" />
        </Notice>
      );
  }
}
