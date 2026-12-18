import { Cause, Effect, Exit, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

vi.mock("@rallly/database", () => ({ prisma: {} }));
vi.mock("@rallly/billing", () => ({}));
vi.mock("@/features/billing/constants", () => ({ isBillingEnabled: true }));

import { createAccountPortalSession, deleteStripeCustomer } from "./mutations";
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

describe("createAccountPortalSession", () => {
  function fakeStripe() {
    let failNextCreate = true;
    const createConfiguration = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (failNextCreate) {
        failNextCreate = false;
        throw new Error("stripe down");
      }
      return { id: "bpc_account" };
    });
    const client = {
      billingPortal: {
        configurations: {
          // Stripe has no matching configuration yet.
          list: vi.fn(async function* () {}),
          create: createConfiguration,
        },
        sessions: {
          create: vi.fn(async () => ({ url: "https://portal.test" })),
        },
      },
    };
    const layer = Layer.succeed(
      StripeClient,
      StripeClient.of({
        request: (call) =>
          Effect.tryPromise({
            // biome-ignore lint/suspicious/noExplicitAny: partial fake client
            try: () => Promise.resolve(call(client as any)),
            catch: (cause) => new StripeRequestError({ cause }),
          }),
      }),
    );
    return { client, createConfiguration, layer };
  }

  // One test, because the configuration id is memoised per process.
  it("shares one in-flight configuration create and retries after a failure", async () => {
    const { createConfiguration, layer } = fakeStripe();
    const openTwice = Effect.all(
      [
        createAccountPortalSession({ customerId: "cus_1" }),
        createAccountPortalSession({ customerId: "cus_2" }),
      ],
      { concurrency: "unbounded" },
    ).pipe(Effect.provide(layer));

    // Both callers wait on the same failed create, and both see it fail.
    const failed = await Effect.runPromiseExit(openTwice);
    expect(Exit.isFailure(failed)).toBe(true);
    expect(createConfiguration).toHaveBeenCalledTimes(1);

    // The failure was not remembered: the next pair creates once more and
    // both get a session.
    const urls = await Effect.runPromise(openTwice);
    expect(urls).toEqual(["https://portal.test", "https://portal.test"]);
    expect(createConfiguration).toHaveBeenCalledTimes(2);

    // Resolved ids are remembered.
    await Effect.runPromise(openTwice);
    expect(createConfiguration).toHaveBeenCalledTimes(2);
  });
});
