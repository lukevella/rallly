import "server-only";

import type { Stripe } from "@rallly/billing";
import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Clock, Data, Effect } from "effect";
import type {
  CreateLicenseInput,
  LicenseCheckoutMetadata,
  LicenseCheckoutProduct,
  LicenseType,
} from "@/features/licensing/schema";
import { generateLicenseKey } from "@/features/licensing/utils";
import { fromPrisma } from "@/lib/effect/db";

const logger = createLogger("licensing/manager");

/**
 * A key the licensing API answers for without validating it. The route
 * renders each reason as its own status and message.
 */
export class LicenseKeyInvalidError extends Data.TaggedError(
  "LicenseKeyInvalidError",
)<{ reason: "not_found" | "not_active" | "expired" }> {}

/**
 * Why a license checkout could not start. `message` is what the buyer sees.
 */
export class LicenseCheckoutError extends Data.TaggedError(
  "LicenseCheckoutError",
)<{ message: string }> {}

export const createLicense = Effect.fn("licensing.createLicense")(function* ({
  type,
  seats,
  expiresAt,
  licenseeEmail,
  licenseeName,
  version,
  idempotencyKey,
}: CreateLicenseInput) {
  const data = {
    licenseKey: generateLicenseKey({ version }),
    version,
    type,
    seats,
    issuedAt: new Date(yield* Clock.currentTimeMillis),
    expiresAt,
    licenseeEmail,
    licenseeName,
  };

  // Upsert with an empty update so concurrent requests with the same key
  // atomically resolve to the existing license instead of racing the insert
  const license = yield* fromPrisma(() =>
    idempotencyKey
      ? prisma.license.upsert({
          where: { idempotencyKey },
          update: {},
          create: { ...data, idempotencyKey },
        })
      : prisma.license.create({ data }),
  );

  return { key: license.licenseKey };
});

const licenseCheckoutProducts: Record<
  LicenseCheckoutProduct,
  { lookupKey: string; type: LicenseType; seats: number }
> = {
  plus: { lookupKey: "plus", type: "PLUS", seats: 5 },
  organization: {
    lookupKey: "organization",
    type: "ORGANIZATION",
    seats: 50,
  },
};

/** A Stripe call rejected; `cause` is the Stripe error. */
class StripeRequestError extends Data.TaggedError("StripeRequestError")<{
  cause: unknown;
}> {}

function stripeRequest<A>(request: () => Promise<A>) {
  return Effect.tryPromise({
    try: request,
    catch: (cause) => new StripeRequestError({ cause }),
  });
}

/**
 * Starts a Stripe Checkout for a self-hosted license. Failing to read the
 * price is a defect carrying the Stripe error, as the Promise version threw
 * it; a failed session create is shown to the buyer.
 *
 * Takes the client rather than billing's `StripeClient` service: billing's
 * webhook imports licensing, so licensing cannot import billing back.
 */
export const createLicenseCheckoutSession = Effect.fn(
  "licensing.createLicenseCheckoutSession",
)(
  function* ({
    product,
    stripe,
  }: {
    product: LicenseCheckoutProduct;
    stripe: Stripe;
  }) {
    const { lookupKey, type, seats } = licenseCheckoutProducts[product];

    const prices = yield* stripeRequest(() =>
      stripe.prices.list({
        lookup_keys: [lookupKey],
      }),
    );

    if (!prices.data || prices.data.length === 0) {
      logger.error({ product }, "No price found for lookup_key");
      return yield* new LicenseCheckoutError({
        message: "Pricing information not found for this product.",
      });
    }

    if (prices.data.length > 1) {
      logger.warn(
        { product },
        "Multiple prices found for lookup_key, using the first one",
      );
    }

    const price = prices.data[0];

    if (!price.id) {
      logger.error({ product }, "Price object is missing an ID");
      return yield* new LicenseCheckoutError({
        message: "Price configuration error.",
      });
    }

    const session = yield* stripeRequest(() =>
      stripe.checkout.sessions.create({
        line_items: [
          {
            price: price.id,
            quantity: 1,
          },
        ],
        mode: "payment",
        success_url: "https://rallly.co/licensing/thank-you",
        allow_promotion_codes: true,
        billing_address_collection: "required",
        tax_id_collection: {
          enabled: true,
        },
        automatic_tax: {
          enabled: true,
        },
        invoice_creation: {
          enabled: true,
        },
        metadata: {
          licenseType: type,
          version: 4,
          seats,
        } satisfies LicenseCheckoutMetadata,
      }),
    ).pipe(
      Effect.catchTag("StripeRequestError", ({ cause }) => {
        logger.error({ error: cause }, "Stripe API error");
        return Effect.fail(
          new LicenseCheckoutError({
            message:
              cause instanceof stripe.errors.StripeError
                ? cause.message
                : "An unexpected error occurred with our payment processor.",
          }),
        );
      }),
    );

    if (!session.url) {
      return yield* new LicenseCheckoutError({
        message: "Something went wrong",
      });
    }

    return { url: session.url };
  },
  Effect.catchTag("StripeRequestError", (error) => Effect.die(error.cause)),
);

/**
 * Installs a validated license as the instance's license.
 *
 * An instance holds exactly one license, so this replaces whatever is
 * currently installed rather than inserting alongside it. A plain create
 * fails with a unique-constraint violation when the same key is re-entered,
 * and silently accumulates rows when a different one is — loadInstanceLicense
 * only ever reads the first by id, so the extras would be invisible but
 * authoritative.
 */
export const setInstanceLicense = Effect.fn("licensing.setInstanceLicense")(
  function* (license: {
    key: string;
    licenseeName: string | null;
    licenseeEmail: string | null;
    issuedAt: Date;
    expiresAt: Date | null;
    seats: number | null;
    type: LicenseType;
    whiteLabelAddon: boolean;
  }) {
    yield* fromPrisma(() =>
      prisma.$transaction([
        prisma.instanceLicense.deleteMany(),
        prisma.instanceLicense.create({
          data: {
            licenseKey: license.key,
            licenseeName: license.licenseeName,
            licenseeEmail: license.licenseeEmail,
            issuedAt: license.issuedAt,
            expiresAt: license.expiresAt,
            seats: license.seats,
            type: license.type,
            whiteLabelAddon: license.whiteLabelAddon,
          },
        }),
      ]),
    );
  },
);

/**
 * Validates a key for a self-hosted instance and records the validation.
 * A key that is unknown, inactive or expired fails with
 * `LicenseKeyInvalidError` and records nothing.
 */
export const validateLicenseKey = Effect.fn("licensing.validateLicenseKey")(
  function* ({
    key,
    fingerprint,
    ipAddress,
    userAgent,
  }: {
    key: string;
    fingerprint?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const license = yield* fromPrisma(() =>
      prisma.license.findUnique({
        where: {
          licenseKey: key,
        },
        select: {
          id: true,
          licenseKey: true,
          status: true,
          issuedAt: true,
          expiresAt: true,
          licenseeEmail: true,
          licenseeName: true,
          seats: true,
          type: true,
          version: true,
          whiteLabelAddon: true,
        },
      }),
    );

    if (!license) {
      return yield* new LicenseKeyInvalidError({ reason: "not_found" });
    }

    if (license.status !== "ACTIVE") {
      return yield* new LicenseKeyInvalidError({ reason: "not_active" });
    }

    const now = new Date(yield* Clock.currentTimeMillis);

    if (license.expiresAt && license.expiresAt < now) {
      return yield* new LicenseKeyInvalidError({ reason: "expired" });
    }

    yield* fromPrisma(() =>
      prisma.licenseValidation.create({
        data: {
          licenseId: license.id,
          ipAddress,
          fingerprint,
          validatedAt: now,
          userAgent,
        },
      }),
    );

    return {
      key: license.licenseKey,
      valid: license.status === "ACTIVE",
      status: license.status,
      issuedAt: license.issuedAt,
      expiresAt: license.expiresAt,
      licenseeEmail: license.licenseeEmail,
      licenseeName: license.licenseeName,
      seats: license.seats,
      type: license.type,
      version: license.version,
      whiteLabelAddon: license.whiteLabelAddon,
    };
  },
);
