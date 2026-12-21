"use client";

import { Button } from "@rallly/ui/button";
import { DropdownMenuItem } from "@rallly/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@rallly/ui/popover";
import { toast } from "@rallly/ui/sonner";
import { BellIcon, BellOffIcon } from "lucide-react";
import { setPollMutedAction } from "@/features/poll/actions";
import { usePoll } from "@/features/poll/client";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/**
 * Muting is the owner's preference, so only the owner sees the controls.
 * The action refreshes the page, which is what flips `poll.muted` in the
 * layout's server props.
 */
function usePollNotifications() {
  const poll = usePoll();
  const { user, ownsObject } = useUser();
  const { t } = useTranslation();
  const { executeOrThrow, isPending } = useSafeAction(setPollMutedAction);
  // The menu item unmounts as the menu closes, so the result is handled at
  // the call site: a hook callback would no longer run.
  const execute = (input: Parameters<typeof executeOrThrow>[0]) => {
    executeOrThrow(input).then(
      (data) => {
        if (!data.ok) {
          return;
        }
        if (input.muted) {
          toast(
            t("notificationToggleMutedToast", {
              defaultValue: "Notifications are off for this poll",
            }),
            {
              icon: <BellOffIcon className="size-4" />,
              action: {
                label: t("undo", { defaultValue: "Undo" }),
                onClick: () => {
                  execute({ pollId: input.pollId, muted: false });
                },
              },
            },
          );
        } else {
          toast(
            t("notificationToggleUnmutedToast", {
              defaultValue: "Notifications are on for this poll",
            }),
            {
              icon: <BellIcon className="size-4" />,
            },
          );
        }
      },
      // useSafeAction reports the error
      () => {},
    );
  };

  return {
    poll,
    canManage: !user?.isGuest && ownsObject(poll),
    setPollMuted: { execute, isPending },
  };
}

/** Mutes or unmutes the organizer's notifications for the poll, for an overflow menu. */
export function NotificationMenuItem() {
  const { poll, canManage, setPollMuted } = usePollNotifications();

  if (!canManage) {
    return null;
  }

  return (
    <DropdownMenuItem
      disabled={setPollMuted.isPending}
      onClick={() => {
        setPollMuted.execute({ pollId: poll.id, muted: !poll.muted });
      }}
    >
      {poll.muted ? <BellIcon /> : <BellOffIcon />}
      {poll.muted ? (
        <Trans i18nKey="unmuteNotifications" defaults="Unmute notifications" />
      ) : (
        <Trans i18nKey="muteNotifications" defaults="Mute notifications" />
      )}
    </DropdownMenuItem>
  );
}

/**
 * A metadata entry under the poll's title, shown only while the poll is
 * muted, so the organizer can tell why its emails stopped. Renders its own
 * `dt`/`dd` pair so nothing is left behind when it is hidden.
 */
export function MutedPollMetadata() {
  const { poll, canManage, setPollMuted } = usePollNotifications();

  if (!canManage || !poll.muted) {
    return null;
  }

  return (
    <div className="flex min-w-0 items-center">
      <dt className="sr-only">
        <Trans i18nKey="notifications" defaults="Notifications" />
      </dt>
      <dd>
        <Popover>
          <PopoverTrigger
            render={<button type="button" />}
            className="flex items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-popup-open:text-foreground"
          >
            <BellOffIcon aria-hidden="true" className="size-4 shrink-0" />
            <Trans i18nKey="muted" defaults="Muted" />
          </PopoverTrigger>
          <PopoverContent align="start">
            <PopoverHeader>
              <PopoverTitle>
                <Trans
                  i18nKey="mutedPollPopoverTitle"
                  defaults="Notifications are muted"
                />
              </PopoverTitle>
              <PopoverDescription>
                <Trans
                  i18nKey="mutedPollPopoverDescription"
                  defaults="You won't get emails about new responses or comments on this poll."
                />
              </PopoverDescription>
            </PopoverHeader>
            <Button
              size="sm"
              className="self-start"
              loading={setPollMuted.isPending}
              disabled={setPollMuted.isPending}
              onClick={() => {
                setPollMuted.execute({ pollId: poll.id, muted: false });
              }}
            >
              <BellIcon data-icon="inline-start" aria-hidden="true" />
              <Trans i18nKey="unmute" defaults="Unmute" />
            </Button>
          </PopoverContent>
        </Popover>
      </dd>
    </div>
  );
}
