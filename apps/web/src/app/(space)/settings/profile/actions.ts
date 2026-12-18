"use server";

import { subject } from "@casl/ability";
import { sendAccountDeletionScheduledEmail } from "@rallly/emails/templates/account-deletion-scheduled";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { after } from "next/server";
import { getInstanceBranding } from "@/emails/branding";
import {
  resumeUserSubscriptionRenewals,
  stopUserSubscriptionRenewals,
} from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import {
  cancelAccountDeletion,
  scheduleAccountDeletion,
} from "@/features/user/account-deletion/mutations";
import { getScheduledDeletionDate } from "@/features/user/account-deletion/utils";
import { hardDeleteUser } from "@/features/user/mutations";
import { getLocale } from "@/i18n/server/get-locale";
import { isSelfHosted } from "@/lib/constants";
import { formatDateTime } from "@/lib/datetime/format";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { deletePostHogPerson, track, trackSystemEvent } from "@/lib/posthog";
import {
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

// Renewals are stopped (cancel_at_period_end) rather than the subscription
// cancelled, so nothing here is irreversible: no charge can land during the
// recovery window, the user keeps the Pro time they paid for, and cancelling
// the deletion restores the subscription. deletedAt is written first; if the
// Stripe call fails, it is rolled back so the two never drift apart. The
// reaper hard-cancels at the end of the window.
export const scheduleAccountDeletionAction = authActionClient
  .metadata({ actionName: "schedule_account_deletion" })
  // Each call hits Stripe and sends an email — keep the ceiling low.
  .use(createRateLimitMiddleware({ requests: 3, duration: "1 h", by: "user" }))
  .action(async ({ ctx }) => {
    if (isSelfHosted) {
      throw new AppError({
        code: "FORBIDDEN",
        message:
          "Self-hosted instances delete accounts immediately instead of scheduling them",
      });
    }

    if (ctx.ability.cannot("delete", subject("User", ctx.user))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not authorized to delete this account",
      });
    }

    const deletedAt = await runEffect(
      scheduleAccountDeletion({ userId: ctx.user.id }),
    );

    let stoppedRenewals: number;
    try {
      stoppedRenewals = await runEffect(
        stopUserSubscriptionRenewals({ userId: ctx.user.id }).pipe(
          Effect.provide(StripeClient.layer),
        ),
      );
    } catch (error) {
      await runEffect(cancelAccountDeletion({ userId: ctx.user.id }));
      throw error;
    }

    track(ctx.user, {
      event: "account_deletion_schedule",
      properties: {
        hadActiveSubscription: stoppedRenewals > 0,
      },
    });

    const locale = ctx.user.locale ?? (await getLocale());
    const branding = await getInstanceBranding();
    const deletionDate = formatDateTime(getScheduledDeletionDate(deletedAt), {
      preset: "dateLong",
      locale,
      timeZone: ctx.user.timeZone,
    });

    after(() =>
      sendAccountDeletionScheduledEmail({
        to: ctx.user.email,
        locale,
        branding,
        props: { deletionDate },
      }),
    );

    refresh();
  });

// Self-hosted instances have no scheduler running the remove-deleted-users
// reaper, so scheduling a deletion would promise a date that never comes.
// Deletion happens immediately instead; there is no recovery window.
export const deleteAccountAction = authActionClient
  .metadata({ actionName: "delete_account" })
  .use(createRateLimitMiddleware({ requests: 3, duration: "1 h", by: "user" }))
  .action(async ({ ctx }) => {
    if (!isSelfHosted) {
      throw new AppError({
        code: "FORBIDDEN",
        message:
          "Immediate account deletion is only available on self-hosted instances",
      });
    }

    if (ctx.ability.cannot("delete", subject("User", ctx.user))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not authorized to delete this account",
      });
    }

    await deletePostHogPerson({ distinctId: ctx.user.id });
    await runEffect(hardDeleteUser({ userId: ctx.user.id }));

    // Personless by design — the person this event is about was just erased.
    trackSystemEvent({ event: "account_deletion_complete" });
  });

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
