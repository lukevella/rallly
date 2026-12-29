"use server";

import { displayedCurrencies, getProPricing } from "@rallly/billing";
import { createLogger } from "@rallly/logger";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { CANCELLATION_COMMENT_MAX_LENGTH } from "@/features/billing/constants";
import {
  getApiPollAddonPrices,
  getApiPollQuotaOverride,
  getProPrices,
  getSpaceSubscription,
} from "@/features/billing/data";
import {
  applyBillingChange,
  createAccountPortalSession,
  createPaymentMethodUpdateSession,
  createStripeSubscriptionUpdateConfirmation,
  previewBillingChange,
  resumeSubscriptionRenewal,
  scheduleSubscriptionCancellation,
} from "@/features/billing/mutations";
import { getNonprofitDiscountGrantedAt } from "@/features/billing/nonprofit/data";
import { ensureNonprofitCoupon } from "@/features/billing/nonprofit/mutations";
import { buildCheckoutDiscountParams } from "@/features/billing/nonprofit/utils";
import type {
  BillingChange,
  CustomerMetadata,
  SubscriptionCheckoutMetadata,
  SubscriptionMetadata,
} from "@/features/billing/schema";
import {
  cancellationReasonSchema,
  confirmedBillingChangeSchema,
  revisedBillingChangeSchema,
} from "@/features/billing/schema";
import { getStripe, StripeClient } from "@/features/billing/service";
import {
  canChangeApiPollTier,
  canChangeBillingInterval,
  changesBillingInApp,
  getBillingRevision,
  isEarlySupporter,
  isStripeCurrencyConflictError,
  needsApiPollAddonPrices,
  resolvePriceSet,
} from "@/features/billing/utils";
import {
  getActiveSpaceForUser,
  getSpaceSeatCount,
} from "@/features/space/data";
import { defineAbilityForMember } from "@/features/space/member/ability";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";
import { validateRedirectUrl } from "@/lib/utils/redirect";

const logger = createLogger("billing");

/** Every billing mutation's only requirement is Stripe. */
function runStripeMutation<A>(
  effect: Effect.Effect<A, DatabaseError, StripeClient | Database>,
) {
  return runEffect(effect.pipe(Effect.provide(StripeClient.layer)));
}

const returnPathSchema = z
  .string()
  .refine(
    (path) => validateRedirectUrl(path) !== undefined,
    "returnPath must be an app-relative path",
  );

export const upgradeToProAction = authActionClient
  .metadata({ actionName: "upgrade_to_pro" })
  .inputSchema(
    z.object({
      period: z.enum(["monthly", "yearly"]).optional(),
      currency: z.enum(displayedCurrencies).optional(),
      returnPath: returnPathSchema.optional(),
    }),
  )
  .action(async ({ ctx, parsedInput }) => {
    // The account stays fully usable during the deletion recovery window,
    // but starting a new subscription that the reaper would cancel is not
    // allowed. ctx.user is database state, not the session snapshot.
    if (ctx.user.deletedAt) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Cannot upgrade an account that is scheduled for deletion",
      });
    }

    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Space not found",
      });
    }

    if (space.ownerId !== ctx.user.id) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You need to be the owner of this space to upgrade it",
      });
    }

    if (space.tier === "pro") {
      // Already subscribed; the billing page has every plan action.
      redirect("/settings/billing");
    }

    const { period, currency, returnPath } = parsedInput;

    const stripe = getStripe();

    let customerId = ctx.user.customerId;

    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: ctx.user.email,
          name: ctx.user.name,
          metadata: {
            userId: ctx.user.id,
          } satisfies CustomerMetadata,
        },
        {
          idempotencyKey: `cust_create_${ctx.user.id}`,
        },
      );

      customerId = customer.id;
    }

    const [proPricingData, nonprofitGrantedAt] = await Promise.all([
      getProPricing({ stripe }),
      getNonprofitDiscountGrantedAt(space.id),
    ]);
    const discount = buildCheckoutDiscountParams(
      nonprofitGrantedAt
        ? await runStripeMutation(ensureNonprofitCoupon())
        : null,
    );

    const createCheckoutSession = (checkoutCurrency?: string) =>
      stripe.checkout.sessions.create({
        success_url: absoluteUrl(returnPath ?? "/settings/billing"),
        cancel_url: absoluteUrl(returnPath ?? "/settings/billing"),
        customer: customerId,
        customer_update: {
          name: "auto",
          address: "auto",
        },
        mode: "subscription",
        // Pin the pay wall currency so the subscription and invoices match it.
        // Adaptive Pricing may still present a local amount, with this currency
        // as the alternative.
        currency: checkoutCurrency,
        ...discount.session,
        billing_address_collection: "auto",
        tax_id_collection: {
          enabled: true,
        },
        metadata: {
          userId: ctx.user.id,
          spaceId: space.id,
        } satisfies SubscriptionCheckoutMetadata,
        subscription_data: {
          metadata: {
            userId: ctx.user.id,
            spaceId: space.id,
          } satisfies SubscriptionMetadata,
        },
        line_items: [
          {
            price:
              period === "yearly"
                ? proPricingData.yearly.id
                : proPricingData.monthly.id,
            quantity: 1,
          },
        ],
        automatic_tax: {
          enabled: true,
        },
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // 30 minutes
        after_expiration: {
          recovery: {
            enabled: true,
            ...discount.recovery,
          },
        },
      });

    // Stripe refuses a currency that conflicts with anything the customer
    // still has open in another one (e.g. a subscription for another space).
    // Retrying without the hint lets Stripe pick the customer's currency.
    const checkoutSession = await createCheckoutSession(currency).catch(
      (error: unknown) => {
        if (currency && isStripeCurrencyConflictError(error)) {
          logger.warn(
            { userId: ctx.user.id, spaceId: space.id, currency },
            "Checkout currency conflicts with the customer, retrying without it",
          );
          return createCheckoutSession();
        }
        throw error;
      },
    );

    if (!checkoutSession.url) {
      throw new AppError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Something went wrong while creating a checkout session",
      });
    }

    track(ctx.user, {
      event: "billing:checkout_start",
      properties: {
        interval: period === "yearly" ? "year" : "month",
        currency: checkoutSession.currency ?? currency,
        nonprofit_discount: Boolean(nonprofitGrantedAt),
      },
      groups: {
        space: space.id,
      },
    });

    redirect(checkoutSession.url);
  });

/**
 * The active space's subscription, proven manageable by the caller: the
 * caller must hold `manage Billing` on the space (owner) and the subscription
 * must belong to that space. Inactive subscriptions are only accepted when
 * `allowInactive` is set, for actions that stay useful after cancellation
 * (invoices, billing details). Every subscription changing action starts here.
 */
async function requireManagedSubscription(
  user: {
    id: string;
    customerId?: string;
  },
  { allowInactive = false }: { allowInactive?: boolean } = {},
) {
  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({ code: "NOT_FOUND", message: "Space not found" });
  }

  const ability = defineAbilityForMember({
    user: { id: user.id },
    space: { id: space.id, ownerId: space.ownerId, role: space.role },
  });

  if (ability.cannot("manage", "Billing")) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Only the space owner can manage billing",
    });
  }

  const subscription = await getSpaceSubscription(space.id);

  if (!subscription || (!subscription.active && !allowInactive)) {
    throw new AppError({
      code: "NOT_FOUND",
      message: allowInactive
        ? "No subscription for this space"
        : "No active subscription for this space",
    });
  }

  if (!user.customerId) {
    throw new AppError({ code: "NOT_FOUND", message: "No customer ID found" });
  }

  return { space, subscription, customerId: user.customerId };
}

type ManagedSubscription = Awaited<
  ReturnType<typeof requireManagedSubscription>
>;

/** The portal would reject the subscription after the owner got there. */
function requirePortalChange({ subscription }: ManagedSubscription) {
  if (changesBillingInApp(subscription)) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "This subscription cannot be changed in the portal",
    });
  }
}

export const switchToYearlyAction = authActionClient
  .metadata({ actionName: "switch_to_yearly" })
  .action(async ({ ctx }) => {
    const managed = await requireManagedSubscription(ctx.user);
    const { space, subscription, customerId } = managed;
    requirePortalChange(managed);

    // The card only offers monthly to yearly, but the action is callable
    // directly, so the same rule is enforced here. Yearly to monthly would
    // need a subscription schedule to let the paid year run out.
    if (!canChangeBillingInterval(subscription)) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "This subscription cannot switch to yearly billing",
      });
    }

    const pricing = await getProPrices();
    const priceSet = resolvePriceSet({
      earlySupporter: isEarlySupporter({
        priceId: subscription.priceId,
        pricing,
      }),
      pricing,
    });

    track(ctx.user, {
      event: "space_billing:switch_to_yearly_submit",
      groups: { space: space.id },
    });

    redirect(
      await runStripeMutation(
        createStripeSubscriptionUpdateConfirmation({
          customerId,
          subscriptionId: subscription.id,
          subscriptionItemId: subscription.subscriptionItemId,
          priceSetIds: [priceSet.monthly.id, priceSet.yearly.id],
          currentPriceId: subscription.priceId,
          item: { price: priceSet.yearly.id, quantity: subscription.quantity },
          returnFlow: "interval",
        }),
      ),
    );
  });

async function requireSeatCount({
  spaceId,
  quantity,
  seatDelta,
}: {
  spaceId: string;
  quantity: number;
  seatDelta: number;
}) {
  const newSeatCount = quantity + seatDelta;

  // The dialog never submits these, but the action is callable directly.
  if (newSeatCount < 1) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Seat count must be at least 1",
    });
  }

  if (seatDelta < 0) {
    const currentSeatUsage = await getSpaceSeatCount(spaceId);
    if (newSeatCount < currentSeatUsage) {
      throw new AppError({
        code: "FORBIDDEN",
        message: `Cannot reduce seats below current usage of ${currentSeatUsage}`,
      });
    }
  }

  return newSeatCount;
}

export const updateSeatsAction = authActionClient
  .metadata({ actionName: "update_seats" })
  .inputSchema(z.object({ seatDelta: z.int() }))
  .action(async ({ ctx, parsedInput }) => {
    const managed = await requireManagedSubscription(ctx.user);
    const { space, subscription, customerId } = managed;
    requirePortalChange(managed);

    const newSeatCount = await requireSeatCount({
      spaceId: space.id,
      quantity: subscription.quantity,
      seatDelta: parsedInput.seatDelta,
    });

    const pricing = await getProPrices();
    const priceSet = resolvePriceSet({
      earlySupporter: isEarlySupporter({
        priceId: subscription.priceId,
        pricing,
      }),
      pricing,
    });

    redirect(
      await runStripeMutation(
        createStripeSubscriptionUpdateConfirmation({
          customerId,
          subscriptionId: subscription.id,
          subscriptionItemId: subscription.subscriptionItemId,
          priceSetIds: [priceSet.monthly.id, priceSet.yearly.id],
          currentPriceId: subscription.priceId,
          item: { quantity: newSeatCount },
          returnFlow: "seats",
        }),
      ),
    );
  });

export const cancelPlanAction = authActionClient
  .metadata({ actionName: "cancel_plan" })
  .inputSchema(
    z.object({
      reason: cancellationReasonSchema,
      comment: z
        .string()
        .trim()
        .max(CANCELLATION_COMMENT_MAX_LENGTH)
        .optional(),
    }),
  )
  .action(async ({ ctx, parsedInput }) => {
    const { space, subscription } = await requireManagedSubscription(ctx.user);

    await runStripeMutation(
      scheduleSubscriptionCancellation({
        subscriptionId: subscription.id,
        reason: parsedInput.reason,
        comment: parsedInput.comment || undefined,
      }),
    );

    track(ctx.user, {
      event: "space_billing:cancel_plan_submit",
      properties: {
        interval: subscription.interval,
        reason: parsedInput.reason,
        has_comment: Boolean(parsedInput.comment),
      },
      groups: { space: space.id },
    });

    refresh();
  });

export const resumePlanAction = authActionClient
  .metadata({ actionName: "resume_plan" })
  .action(async ({ ctx }) => {
    // Resuming inside the deletion recovery window would fight the reaper;
    // cancelling the deletion is the path that restores renewals.
    if (ctx.user.deletedAt) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Cancel the account deletion to resume the subscription",
      });
    }

    const { space, subscription } = await requireManagedSubscription(ctx.user);

    await runStripeMutation(
      resumeSubscriptionRenewal({ subscriptionId: subscription.id }),
    );

    track(ctx.user, {
      event: "space_billing:resume_plan_click",
      properties: { interval: subscription.interval },
      groups: { space: space.id },
    });

    refresh();
  });

export const openBillingDetailsAction = authActionClient
  .metadata({ actionName: "open_billing_details" })
  .action(async ({ ctx }) => {
    // Invoices stay reachable after the subscription ends.
    const { space, customerId } = await requireManagedSubscription(ctx.user, {
      allowInactive: true,
    });

    track(ctx.user, {
      event: "space_billing:billing_details_click",
      groups: { space: space.id },
    });

    redirect(
      await runStripeMutation(createAccountPortalSession({ customerId })),
    );
  });

export const openPaymentMethodUpdateAction = authActionClient
  .metadata({ actionName: "open_payment_method_update" })
  .action(async ({ ctx }) => {
    const { space, customerId } = await requireManagedSubscription(ctx.user);

    track(ctx.user, {
      event: "space_billing:payment_method_click",
      groups: { space: space.id },
    });

    redirect(
      await runStripeMutation(createPaymentMethodUpdateSession({ customerId })),
    );
  });

/**
 * Checks that a change can be made in the app rather than in the Stripe portal
 * and returns its prices. Both the preview and the change itself go through
 * here, because each is callable directly.
 */
async function requireBillingChange(
  { space, subscription }: ManagedSubscription,
  change: BillingChange,
) {
  if (change.type === "api_tier") {
    // Hiding the tier picker is not enough: nothing may be sold before launch.
    if (!isFeatureEnabled("apiPollQuota")) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "The API add-on is not available",
      });
    }
    if (!canChangeApiPollTier(subscription)) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "This subscription cannot change its API add-on",
      });
    }
  } else if (!changesBillingInApp(subscription)) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "This change goes through the portal",
    });
  }

  if (change.type === "interval" && !canChangeBillingInterval(subscription)) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "This subscription cannot switch to yearly billing",
    });
  }

  if (change.type === "seats") {
    await requireSeatCount({
      spaceId: space.id,
      quantity: subscription.quantity,
      seatDelta: change.seatDelta,
    });
  }

  const [pro, apiPollAddon] = await Promise.all([
    getProPrices(),
    needsApiPollAddonPrices({ subscription, change })
      ? getApiPollAddonPrices()
      : null,
  ]);

  return { pro, apiPollAddon };
}

export const previewBillingChangeAction = authActionClient
  .metadata({ actionName: "preview_billing_change" })
  .inputSchema(revisedBillingChangeSchema)
  .action(async ({ ctx, parsedInput: { revision, change } }) => {
    const managed = await requireManagedSubscription(ctx.user);
    const { space, subscription } = managed;

    // A seat change is relative to the count on the owner's page.
    if (getBillingRevision(subscription) !== revision) {
      refresh();
      return { ok: false as const, reason: "conflict" as const };
    }

    const [prices, quotaOverride] = await Promise.all([
      requireBillingChange(managed, change),
      getApiPollQuotaOverride(space.id),
    ]);

    return runStripeMutation(
      previewBillingChange({
        subscription,
        change,
        prices,
        quotaOverride,
      }).pipe(
        Effect.map((preview) => ({
          ok: true as const,
          revision,
          ...preview,
        })),
        Effect.catchTag("BillingChangeRejected", ({ reason }) =>
          Effect.succeed({ ok: false as const, reason }),
        ),
      ),
    );
  });

export const applyBillingChangeAction = authActionClient
  .metadata({ actionName: "apply_billing_change" })
  .inputSchema(confirmedBillingChangeSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { revision, change, prorationDate, priceIds } = parsedInput;
    const managed = await requireManagedSubscription(ctx.user);
    const { space, subscription } = managed;

    // Before the change is checked, which would refuse it for a reason that
    // is about a subscription the owner never saw.
    if (getBillingRevision(subscription) !== revision) {
      refresh();
      return { ok: false as const, reason: "conflict" as const };
    }

    const prices = await requireBillingChange(managed, change);

    if (change.type === "api_tier") {
      track(ctx.user, {
        event: "api_poll_quota:tier_change_submit",
        properties: { from: subscription.apiAddonTier, to: change.tier },
        groups: { space: space.id },
      });
    } else if (change.type === "interval") {
      track(ctx.user, {
        event: "space_billing:switch_to_yearly_submit",
        groups: { space: space.id },
      });
    }

    const result = await runStripeMutation(
      applyBillingChange({
        spaceId: space.id,
        subscription,
        change,
        prices,
        prorationDate,
        priceIds,
      }).pipe(
        Effect.catchTag("BillingChangeRejected", ({ reason }) =>
          Effect.succeed({ ok: false as const, reason }),
        ),
        Effect.catchTag("BillingPreviewExpired", () =>
          Effect.succeed({
            ok: false as const,
            reason: "preview_expired" as const,
          }),
        ),
      ),
    );

    // On a conflict the page shows a subscription that has since changed
    if (result.ok || result.reason === "conflict") {
      refresh();
    }

    return result;
  });
