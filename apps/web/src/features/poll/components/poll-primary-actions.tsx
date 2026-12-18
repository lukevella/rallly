"use client";

import { posthog } from "@rallly/posthog/client";
import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { LogInIcon, Share2Icon } from "lucide-react";
import { Link } from "@/components/link";
import { usePoll } from "@/features/poll/client";
import {
  SharePollDialog,
  useSharePollDialog,
} from "@/features/poll/components/share-dialog";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";

type ActionBarProps = {
  onShare: () => void;
  /** Null for a signed in host, who has nothing to log in to. */
  login: { href: string; onClick: () => void } | null;
};

function DesktopActionBar({ onShare, login }: ActionBarProps) {
  return (
    <>
      <Button variant={login ? "default" : "primary"} onClick={onShare}>
        <Share2Icon data-icon="inline-start" />
        <Trans i18nKey="share" defaults="Share" />
      </Button>
      {login ? (
        <Link {...login} className={buttonVariants({ variant: "primary" })}>
          <LogInIcon data-icon="inline-start" />
          <Trans i18nKey="logInToManage" defaults="Log in to manage" />
        </Link>
      ) : null}
    </>
  );
}

function MobileActionBar({ onShare, login }: ActionBarProps) {
  const { t } = useTranslation();
  return (
    <>
      <Button
        variant={login ? "default" : "primary"}
        size="icon"
        aria-label={t("share", { defaultValue: "Share" })}
        onClick={onShare}
      >
        <Share2Icon />
      </Button>
      {login ? (
        <Link
          {...login}
          className={buttonVariants({ variant: "primary", size: "icon" })}
          aria-label={t("logInToManage", { defaultValue: "Log in to manage" })}
        >
          <LogInIcon />
        </Link>
      ) : null}
    </>
  );
}

/**
 * The legacy page's share and log in actions. The page only serves polls in
 * no space, which can't be finalized: logging in moves a guest's polls into
 * their space. Both bars render and CSS picks one, so the server markup is
 * right for either screen size; the dialog lives outside the bars so it
 * mounts once.
 */
export function PollPrimaryActions() {
  const poll = usePoll();
  const { user } = useUser();
  const share = useSharePollDialog(poll.id);

  const actionBarProps: ActionBarProps = {
    onShare: () => share.open("manual"),
    login:
      user?.isGuest === false
        ? null
        : {
            href: `/login?redirectTo=${encodeURIComponent(`/polls/${poll.id}`)}`,
            onClick: () =>
              posthog?.capture("poll_admin:login_to_manage_click", {
                poll_id: poll.id,
              }),
          },
  };

  return (
    <>
      <div className="contents sm:hidden">
        <MobileActionBar {...actionBarProps} />
      </div>
      <div className="hidden sm:contents">
        <DesktopActionBar {...actionBarProps} />
      </div>
      <SharePollDialog
        {...share.dialog.dialogProps}
        pollId={poll.id}
        inviteLink={poll.inviteLink}
      />
    </>
  );
}
