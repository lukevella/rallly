import "server-only";

import type { Stripe } from "@rallly/billing";
import { createStripeClient } from "@rallly/billing";
import { Context, Data, Effect, Layer } from "effect";

import { isBillingEnabled } from "@/features/billing/constants";

let stripeClient: Stripe | undefined;

export function getStripe() {
  if (!isBillingEnabled) {
    throw new Error("Stripe is unavailable because billing is disabled");
  }

  if (!stripeClient) {
    const secretKey = process.env.STRIPE_SECRET_KEY;

    if (!secretKey) {
      throw new Error("STRIPE_SECRET_KEY must be set when billing is enabled");
    }

    stripeClient = createStripeClient({ secretKey });
  }

  return stripeClient;
}

/** A Stripe call rejected; `cause` is the Stripe error. */
export class StripeRequestError extends Data.TaggedError("StripeRequestError")<{
  cause: unknown;
}> {}

/**
 * Stripe for mutation Effects. `request` lifts one call on the client into
 * an Effect that fails with `StripeRequestError`, so a mutation can branch
 * on a Stripe error code (`resource_missing`) and turn the rest into a
 * defect carrying the Stripe error itself.
 *
 * The client is resolved per call, not when the layer is built: self-hosted
 * instances provide this layer too, and only reach Stripe behind
 * `isBillingEnabled`. Tests provide a stub layer around a fake client.
 */
export class StripeClient extends Context.Service<
  StripeClient,
  {
    request<A>(
      call: (stripe: Stripe) => PromiseLike<A>,
    ): Effect.Effect<A, StripeRequestError>;
  }
>()("rallly/billing/StripeClient") {
  static readonly layer = Layer.succeed(
    StripeClient,
    StripeClient.of({
      request: (call) =>
        Effect.tryPromise({
          try: () => Promise.resolve(call(getStripe())),
          catch: (cause) => new StripeRequestError({ cause }),
        }),
    }),
  );
}
