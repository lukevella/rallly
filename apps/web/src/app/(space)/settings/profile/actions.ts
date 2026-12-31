"use server";

import { subject } from "@casl/ability";
import { sendDeleteAccountCodeEmail } from "@rallly/emails/templates/delete-account-code";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { getInstanceBranding } from "@/emails/branding";
import {
  cancelUserSubscriptions,
  deleteStripeCustomer,
  resumeUserSubscriptionRenewals,
} from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import { queueContentUnassignedEmails } from "@/features/space/member/mutations";
import {
  cancelAccountDeletion,
  consumeAccountDeletionCode,
  issueAccountDeletionCode,
} from "@/features/user/account-deletion/mutations";
import { accountDeletionCodeSchema } from "@/features/user/account-deletion/schema";
import { hardDeleteUser } from "@/features/user/mutations";
import { getLocale } from "@/i18n/server/get-locale";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { deletePostHogPerson, track, trackSystemEvent } from "@/lib/posthog";
import {
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

export const sendAccountDeletionCodeAction = authActionClient
  .metadata({ actionName: "send_account_deletion_code" })
  .use(createRateLimitMiddleware({ requests: 5, duration: "1 h", by: "user" }))
  .action(async ({ ctx }) => {
    if (ctx.ability.cannot("delete", subject("User", ctx.user))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not authorized to delete this account",
      });
    }

    const { email } = ctx.user;
    const code = await runEffect(
      issueAccountDeletionCode({ userId: ctx.user.id, email }),
    );
    const locale = ctx.user.locale ?? (await getLocale());
    const branding = await getInstanceBranding();

    // Awaited, unlike other emails: the user cannot continue without the
    // code, so the dialog must know when it was not sent.
    const sent = await sendDeleteAccountCodeEmail({
      to: email,
      locale,
      branding,
      props: { code },
    });

    return { ok: sent };
  });

// The code proves the user can read the account's inbox: an open session
// alone must not be enough to erase the account.
//
// Irreversible, so the external stores go first: if one fails, the account is
// still there and the user can retry. Every step is safe to repeat. PostHog
// comes before Stripe because it costs the user nothing if a later step fails.
export const deleteAccountAction = authActionClient
  .metadata({ actionName: "delete_account" })
  .use(createRateLimitMiddleware({ requests: 15, duration: "1 h", by: "user" }))
  .inputSchema(accountDeletionCodeSchema)
  .action(async ({ ctx, parsedInput }) => {
    if (ctx.ability.cannot("delete", subject("User", ctx.user))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not authorized to delete this account",
      });
    }

    const confirmation = await runEffect(
      consumeAccountDeletionCode({
        userId: ctx.user.id,
        email: ctx.user.email,
        code: parsedInput.code,
      }).pipe(
        Effect.as({ ok: true as const }),
        Effect.catchTags({
          AccountDeletionCodeError: ({ reason }) =>
            Effect.succeed({ ok: false as const, reason }),
        }),
      ),
    );
    if (!confirmation.ok) {
      return confirmation;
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

    await runEffect(
      hardDeleteUser({ userId: ctx.user.id }).pipe(
        Effect.flatMap(({ spaceIds }) =>
          queueContentUnassignedEmails({ spaceIds, actorId: ctx.user.id }),
        ),
      ),
    );

    // Personless by design — the person this event is about was just erased.
    trackSystemEvent({ event: "account_deletion_complete" });

    return confirmation;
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
