import { Cause, Effect, Exit, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

vi.mock("@rallly/database", () => ({ prisma: {} }));
vi.mock("@rallly/billing", () => ({}));
vi.mock("@/features/billing/constants", () => ({ isBillingEnabled: true }));

import { deleteStripeCustomer } from "./mutations";
import { StripeClient, StripeRequestError } from "./service";

function stripeFailing(cause: unknown) {
  return Layer.succeed(
    StripeClient,
    StripeClient.of({
      request: () => Effect.fail(new StripeRequestError({ cause })),
    }),
  );
}

describe("deleteStripeCustomer", () => {
  it("treats a customer Stripe no longer has as deleted", async () => {
    const exit = await Effect.runPromiseExit(
      deleteStripeCustomer({ customerId: "cus_gone" }).pipe(
        Effect.provide(stripeFailing({ code: "resource_missing" })),
      ),
    );

    expect(Exit.isSuccess(exit)).toBe(true);
  });

  it("dies with any other Stripe error as it was thrown", async () => {
    const stripeError = Object.assign(new Error("rate limited"), {
      code: "rate_limit",
    });
    const exit = await Effect.runPromiseExit(
      deleteStripeCustomer({ customerId: "cus_1" }).pipe(
        Effect.provide(stripeFailing(stripeError)),
      ),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(stripeError);
  });
});
