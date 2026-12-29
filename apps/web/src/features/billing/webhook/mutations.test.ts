import type { Stripe } from "@rallly/billing";
import { Cause, Effect, Exit, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

// `@/env` validates at import and refuses to run under jsdom, and importing
// the database package opens a client.
vi.mock("@/env", () => ({ env: {} }));
vi.mock("@rallly/database", () => ({ prisma: {} }));

import { StripeClient } from "@/features/billing/service";
import {
  LicenseCreationError,
  LicenseManager,
} from "@/features/licensing/service";
import { Database } from "@/lib/effect/db";
import { handleStripeWebhookEvent } from "./mutations";

describe("handleStripeWebhookEvent", () => {
  it("dies with the original error when a license is not created, so Stripe retries", async () => {
    const original = new Error("Failed to create license.");
    const createLicense = vi.fn(() =>
      Effect.fail(new LicenseCreationError({ cause: original })),
    );

    const exit = await Effect.runPromiseExit(
      handleStripeWebhookEvent({
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_1",
            subscription: null,
            metadata: { licenseType: "PLUS", version: "4", seats: "5" },
            customer_details: { email: "buyer@example.com", name: null },
          },
        },
      } as unknown as Stripe.Event).pipe(
        Effect.provide(
          Layer.mergeAll(
            StripeClient.layer,
            Database.layer(() => ({}) as never),
            Layer.succeed(
              LicenseManager,
              LicenseManager.of({
                createLicense,
                validateLicenseKey: () => Effect.die("not used"),
              }),
            ),
          ),
        ),
      ),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(original);
    expect(createLicense).toHaveBeenCalledWith({
      type: "PLUS",
      licenseeEmail: "buyer@example.com",
      licenseeName: undefined,
      version: 4,
      seats: 5,
      idempotencyKey: "cs_1",
    });
  });
});
