import "server-only";

import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { runQueuedEmailDelivery } from "@/emails/queue";
import {
  cancelUserSubscriptions,
  deleteStripeCustomer,
} from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import { syncCalendarEntries } from "@/features/calendars/entry/mutations";
import { CalendarEvents } from "@/features/calendars/entry/service";
import {
  autoClosePolls,
  deleteInactivePolls,
  removeDeletedPolls,
} from "@/features/poll/mutations";
import { queueContentUnassignedEmails } from "@/features/space/member/mutations";
import { findUsersScheduledForRemoval } from "@/features/user/account-deletion/data";
import { getAccountDeletionCutoff } from "@/features/user/account-deletion/utils";
import {
  deleteOrphanedAnonymousUsers,
  hardDeleteUser,
} from "@/features/user/mutations";
import { deliverWebhooks } from "@/features/webhook/mutations";
import { WebhookSender } from "@/features/webhook/service";
import { runEffect } from "@/lib/effect/run";
import {
  deletePostHogPerson,
  flushPostHog,
  trackSystemEvent,
} from "@/lib/posthog";

const logger = createLogger("house-keeping");

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const REMOVE_DELETED_USERS_BATCH_SIZE = 50;
// Backlog beyond this spills to the next daily run instead of risking a
// function timeout mid-user.
const REMOVE_DELETED_USERS_MAX_PER_RUN = 500;

// Reaper for accounts whose scheduled deletion passed the recovery window.
// Composed here because it spans features: external stores go first — Stripe
// (defensive subscription cancel, then the customer object; invoices are
// lawfully retained by Stripe) and PostHog — so a failure there leaves the
// user row in place for the next run to retry.
async function removeDeletedUsers() {
  const cutoff = getAccountDeletionCutoff();
  const failedUserIds: string[] = [];
  let deletedUsers = 0;

  while (
    deletedUsers + failedUserIds.length <
    REMOVE_DELETED_USERS_MAX_PER_RUN
  ) {
    const users = await findUsersScheduledForRemoval({
      cutoff,
      excludeUserIds: failedUserIds,
      limit: REMOVE_DELETED_USERS_BATCH_SIZE,
    });

    if (users.length === 0) {
      break;
    }

    for (const user of users) {
      try {
        await runEffect(
          cancelUserSubscriptions({ userId: user.id }).pipe(
            Effect.provide(StripeClient.layer),
          ),
        );

        if (user.customerId) {
          await runEffect(
            deleteStripeCustomer({ customerId: user.customerId }).pipe(
              Effect.provide(StripeClient.layer),
            ),
          );
        }

        await deletePostHogPerson({ distinctId: user.id });

        await runEffect(
          hardDeleteUser({ userId: user.id }).pipe(
            Effect.flatMap(({ spaceIds }) =>
              queueContentUnassignedEmails({ spaceIds, actorId: user.id }),
            ),
          ),
        );

        // Personless by design — the person this event is about was just
        // erased, so it must not create or attach to a profile.
        trackSystemEvent({ event: "account_deletion_complete" });

        deletedUsers++;
      } catch (error) {
        logger.error(
          { userId: user.id, error },
          "Failed to remove user scheduled for deletion",
        );
        failedUserIds.push(user.id);
      }
    }
  }

  if (deletedUsers + failedUserIds.length >= REMOVE_DELETED_USERS_MAX_PER_RUN) {
    logger.warn(
      { deletedUsers, failed: failedUserIds.length },
      "Reached the per-run cap for removing deleted users; remaining backlog spills to the next run",
    );
  }

  return deletedUsers;
}

/**
 * Every house-keeping task. On Vercel each one is a cron in vercel.json that
 * calls `/api/house-keeping/<name>`; a self-hosted server runs them itself,
 * every `intervalMs` (see scheduler.ts). Composed here, outside the features,
 * because the tasks span them. Each must be safe to run again at any time.
 */
export const houseKeepingTasks = [
  {
    name: "auto-close-polls",
    intervalMs: HOUR_MS,
    runsInDevelopment: false,
    run: async () => {
      const closed = await runEffect(autoClosePolls());

      logger.info(
        { task: "auto-close-polls", closed },
        "Closed polls with all options ended",
      );

      return { closed };
    },
  },
  {
    name: "delete-inactive-polls",
    intervalMs: DAY_MS,
    runsInDevelopment: false,
    run: async () => {
      const markedDeleted = await runEffect(deleteInactivePolls());

      logger.info(
        { task: "delete-inactive-polls", markedDeleted },
        "Marked inactive polls as deleted",
      );

      return { markedDeleted };
    },
  },
  {
    name: "remove-deleted-polls",
    intervalMs: DAY_MS,
    runsInDevelopment: false,
    run: async () => {
      const deletedPolls = await runEffect(removeDeletedPolls());

      logger.info(
        { task: "remove-deleted-polls", deletedPolls },
        "Removed polls marked deleted over 7 days ago",
      );

      return { deleted: { polls: deletedPolls } };
    },
  },
  {
    name: "remove-deleted-users",
    intervalMs: DAY_MS,
    runsInDevelopment: false,
    run: async () => {
      const deletedUsers = await removeDeletedUsers();

      await flushPostHog();

      logger.info(
        { task: "remove-deleted-users", deletedUsers },
        "Removed users whose scheduled deletion passed the recovery window",
      );

      return { deleted: { users: deletedUsers } };
    },
  },
  {
    name: "delete-orphaned-anonymous-users",
    intervalMs: HOUR_MS,
    runsInDevelopment: false,
    run: async () => {
      const deleted = await runEffect(deleteOrphanedAnonymousUsers());

      // Runs hourly and most runs find nothing, so stay quiet unless there was
      // work — otherwise the signal is buried in 24 no-op lines a day.
      if (deleted > 0) {
        logger.info(
          { task: "delete-orphaned-anonymous-users", deleted },
          "Deleted orphaned anonymous guest users idle longer than the session length",
        );
      }

      return { deleted: { anonymousUsers: deleted } };
    },
  },
  {
    name: "deliver-webhooks",
    intervalMs: MINUTE_MS,
    runsInDevelopment: false,
    run: async () => {
      // The scheduled run over every space. A write schedules its own scoped
      // run in-process (scheduleWebhookDispatch); this one is the guarantee.
      const summary = await runEffect(
        deliverWebhooks({ now: new Date() }).pipe(
          Effect.provide(WebhookSender.layer),
        ),
      );

      // Runs every minute and most runs find nothing; log only when there was
      // work so the signal isn't buried in 1,440 no-op lines a day.
      if (
        summary.fannedOut > 0 ||
        summary.attempted > 0 ||
        summary.reclaimed > 0
      ) {
        logger.info(
          { task: "deliver-webhooks", ...summary },
          "Dispatched webhook deliveries",
        );
      }

      return summary;
    },
  },
  {
    name: "send-queued-emails",
    intervalMs: MINUTE_MS,
    runsInDevelopment: true,
    run: async () => {
      // The scheduled drain behind each action's own first batch. Each run
      // sends one batch, so a large fan-out goes out at that rate.
      const summary = await runQueuedEmailDelivery({});

      // Some handlers capture events, such as the review request send.
      await flushPostHog();

      // Runs every minute and most runs find nothing.
      if (
        summary.attempted > 0 ||
        summary.abandoned > 0 ||
        summary.purged > 0
      ) {
        logger.info(
          { task: "send-queued-emails", ...summary },
          "Sent queued emails",
        );
      }

      return summary;
    },
  },
  {
    name: "sync-calendar-entries",
    intervalMs: MINUTE_MS,
    runsInDevelopment: true,
    run: async () => {
      // Finishes calendar events a request could not: ones it was cut off
      // creating, and removals the provider did not answer. Also with calendar
      // events turned off, to settle the ones there are.
      const summary = await runEffect(
        syncCalendarEntries().pipe(Effect.provide(CalendarEvents.layer)),
      );

      if (summary.attempted > 0) {
        logger.info(
          { task: "sync-calendar-entries", ...summary },
          "Synced calendar entries",
        );
      }

      return summary;
    },
  },
] as const satisfies ReadonlyArray<{
  name: string;
  intervalMs: number;
  runsInDevelopment: boolean;
  run: () => Promise<object>;
}>;
