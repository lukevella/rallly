import type { Stripe } from "@rallly/billing";
import * as Sentry from "@sentry/nextjs";
import { Effect, Layer } from "effect";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getStripe, StripeClient } from "@/features/billing/service";
import { handleStripeWebhookEvent } from "@/features/billing/webhook/mutations";
import { LicenseManager } from "@/features/licensing/service";
import { isSelfHosted } from "@/lib/constants";
import { runEffect } from "@/lib/effect/run";
import { withPostHog } from "@/lib/posthog";

const handler = async (request: NextRequest) => {
  if (isSelfHosted) {
    return NextResponse.json(
      { error: "This endpoint is not available on self-hosted instances" },
      { status: 410 },
    );
  }
  const body = await request.text();
  // biome-ignore lint/style/noNonNullAssertion: Fix this later
  const sig = request.headers.get("stripe-signature")!;
  const stripeSigningSecret = process.env.STRIPE_SIGNING_SECRET;

  if (!stripeSigningSecret) {
    Sentry.captureException(new Error("STRIPE_SIGNING_SECRET is not set"));
    return NextResponse.json(
      { error: "STRIPE_SIGNING_SECRET is not set" },
      { status: 500 },
    );
  }

  let event: Stripe.Event;

  try {
    event = getStripe().webhooks.constructEvent(body, sig, stripeSigningSecret);
  } catch (err) {
    Sentry.captureException(err);
    return NextResponse.json(
      { error: "Webhook Error: Failed to construct event" },
      { status: 400 },
    );
  }

  try {
    const result = await runEffect(
      handleStripeWebhookEvent(event).pipe(
        Effect.provide(
          Layer.mergeAll(StripeClient.layer, LicenseManager.layer),
        ),
        // An event the handler cannot process takes the same path as any
        // other failure: a non-2xx so Stripe retries it.
        Effect.catchTag("StripeWebhookEventError", (error) =>
          Effect.succeed({ failed: error }),
        ),
      ),
    );

    if ("failed" in result) {
      return webhookError(result.failed);
    }

    if (!result.handled) {
      Sentry.captureException(new Error(`Unhandled event type: ${event.type}`));
      return NextResponse.json({ received: true, ignored: true });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    return webhookError(err);
  }
};

function webhookError(err: unknown) {
  Sentry.captureException(err);
  return NextResponse.json(
    {
      error: `Webhook Error: ${err instanceof Error ? err.message : "Unknown error"}`,
    },
    { status: 400 },
  );
}

export const POST = withPostHog(handler);
