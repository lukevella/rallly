import "server-only";

import { Effect } from "effect";
import {
  NONPROFIT_COUPON_ID,
  NONPROFIT_DISCOUNT_PERCENT,
} from "@/features/billing/nonprofit/constants";
import { StripeClient } from "@/features/billing/service";
import {
  isStripeErrorCode,
  isStripeResourceMissingError,
} from "@/features/billing/utils";

let couponEnsured = false;

/**
 * The Stripe coupon behind the discount, created on first use so there is
 * no dashboard step and test and live mode behave the same. Remembered per
 * process once it exists; a failed attempt is not, so the next call retries.
 * Two first uses racing, in one process or two, both end with the coupon:
 * the loser's create fails with `resource_already_exists`.
 *
 * Any other Stripe failure is a defect carrying the Stripe error itself, so
 * `runEffect` rethrows it exactly as the Promise version threw it.
 */
export const ensureNonprofitCoupon = Effect.fn("billing.ensureNonprofitCoupon")(
  function* () {
    if (couponEnsured) {
      return NONPROFIT_COUPON_ID;
    }

    const stripe = yield* StripeClient;

    yield* stripe
      .request((client) => client.coupons.retrieve(NONPROFIT_COUPON_ID))
      .pipe(
        Effect.asVoid,
        Effect.catchIf(
          (error) => isStripeResourceMissingError(error.cause),
          () =>
            stripe
              .request((client) =>
                client.coupons.create({
                  id: NONPROFIT_COUPON_ID,
                  percent_off: NONPROFIT_DISCOUNT_PERCENT,
                  duration: "forever",
                  name: "Nonprofit discount",
                }),
              )
              .pipe(
                Effect.asVoid,
                // Two processes racing on first use: the other one won.
                Effect.catchIf(
                  (error) =>
                    isStripeErrorCode(error.cause, "resource_already_exists"),
                  () => Effect.void,
                ),
              ),
        ),
      );

    couponEnsured = true;
    return NONPROFIT_COUPON_ID;
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);
