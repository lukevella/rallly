"use server";

import { subject } from "@casl/ability";
import { Effect } from "effect";
import { refresh } from "next/cache";
import {
  cancelUserSubscriptions,
  deleteStripeCustomer,
  resumeUserSubscriptionRenewals,
} from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import { cancelAccountDeletion } from "@/features/user/account-deletion/mutations";
import { hardDeleteUser } from "@/features/user/mutations";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { deletePostHogPerson, track, trackSystemEvent } from "@/lib/posthog";
import {
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

// Irreversible, so the external stores go first: if one fails, the account is
// still there and the user can retry. Every step is safe to repeat. PostHog
// comes before Stripe because it costs the user nothing if a later step fails.
export const deleteAccountAction = authActionClient
  .metadata({ actionName: "delete_account" })
  .use(createRateLimitMiddleware({ requests: 3, duration: "1 h", by: "user" }))
  .action(async ({ ctx }) => {
    if (ctx.ability.cannot("delete", subject("User", ctx.user))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not authorized to delete this account",
      });
    }

    await deletePostHogPerson({ distinctId: ctx.user.id });

    // Ends the subscription now, without a refund. Both are no-ops without
    // billing.
    await runEffect(
      cancelUserSubscriptions({ userId: ctx.user.id }).pipe(
        Effect.provide(StripeClient.layer),
      ),
    );
    if (ctx.user.customerId) {
      await runEffect(
        deleteStripeCustomer({ customerId: ctx.user.customerId }).pipe(
          Effect.provide(StripeClient.layer),
        ),
      );
    }

    await runEffect(hardDeleteUser({ userId: ctx.user.id }));

    // Personless by design — the person this event is about was just erased.
    trackSystemEvent({ event: "account_deletion_complete" });
  });

// Nothing schedules a deletion any more. This and the pending notice stay for
// accounts scheduled before deletion became immediate, until the last of
// their recovery windows has passed.
export const cancelAccountDeletionAction = authActionClient
  .metadata({ actionName: "cancel_account_deletion" })
  .use(createRateLimitMiddleware({ requests: 10, duration: "1 h", by: "user" }))
  .action(async ({ ctx }) => {
    await runEffect(cancelAccountDeletion({ userId: ctx.user.id }));
    await runEffect(
      resumeUserSubscriptionRenewals({ userId: ctx.user.id }).pipe(
        Effect.provide(StripeClient.layer),
      ),
    );

    track(ctx.user, { event: "account_deletion_cancel" });

    refresh();
  });
