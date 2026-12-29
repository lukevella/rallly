import "server-only";

import { createLogger } from "@rallly/logger";
import { Context, Data, Effect, Layer } from "effect";
import type * as z from "zod";
import { env } from "@/env";
import type {
  CreateLicenseInput,
  ValidateLicenseInputKeySchema,
} from "@/features/licensing/schema";
import {
  createLicenseResponseSchema,
  validateLicenseKeyResponseSchema,
} from "@/features/licensing/schema";

const logger = createLogger("licensing/manager");

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Where the licensing API is and the token that creates licenses. Self-hosted
 * instances have no token. Tests provide a value instead of mutating the
 * environment.
 */
export const LicenseApiConfig = Context.Reference<{
  apiUrl: string;
  authToken?: string;
}>("rallly/licensing/LicenseApiConfig", {
  defaultValue: () => ({
    apiUrl:
      env.LICENSE_API_URL ?? "https://licensing.rallly.co/api/licensing/v1",
    authToken: env.LICENSE_API_AUTH_TOKEN,
  }),
});

/**
 * The request never got an answer. `message` tells the operator of a
 * self-hosted instance which part to look at; `cause` is the fetch error.
 */
export class LicenseApiUnreachableError extends Data.TaggedError(
  "LicenseApiUnreachableError",
)<{
  reason: "timeout" | "tls" | "network";
  code: string;
  message: string;
  cause: unknown;
}> {}

/** The API answered with an error status; `cause` is the response body. */
export class LicenseApiResponseError extends Data.TaggedError(
  "LicenseApiResponseError",
)<{ message: string; cause: unknown }> {}

/** No license was created; `cause` is the original error. */
export class LicenseCreationError extends Data.TaggedError(
  "LicenseCreationError",
)<{ cause: unknown }> {}

/**
 * TLS failures reach us as `TypeError: fetch failed` with the real reason on
 * `cause.code` — the same shape DNS and connection-refused failures take. The
 * message alone is identical in every case, so the code is the only signal
 * worth logging: a self-hosted instance behind a TLS-intercepting proxy is
 * indistinguishable from a dead DNS entry without it.
 */
const TLS_ERROR_CODE_PATTERN =
  /^(CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_(GET|VERIFY)_|ERR_TLS_)/;

function describeFetchFailure(error: unknown) {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return {
      reason: "timeout" as const,
      code: "TIMEOUT",
      message: `Licensing service did not respond within ${REQUEST_TIMEOUT_MS}ms.`,
    };
  }

  // Only "fetch failed" carries a transport fault. Other TypeErrors are
  // programming or configuration faults — a malformed LICENSE_API_URL throws
  // "Failed to parse URL from ..." — and reporting those as connectivity would
  // send an operator to debug a network that is working fine.
  if (error instanceof TypeError && error.message === "fetch failed") {
    const code = (error.cause as { code?: string } | undefined)?.code;

    if (code && TLS_ERROR_CODE_PATTERN.test(code)) {
      return {
        reason: "tls" as const,
        code,
        message:
          "TLS verification failed when contacting the licensing service. " +
          "If this instance is behind a proxy that intercepts HTTPS, point " +
          "NODE_EXTRA_CA_CERTS at your root CA certificate and restart.",
      };
    }

    return {
      reason: "network" as const,
      code: code ?? "UNKNOWN",
      message: "Could not reach the licensing service.",
    };
  }

  return null;
}

/**
 * The signal keeps its own `TimeoutError` instead of using `Effect.timeout`, so
 * the limit also covers reading the body and callers see the fetch error.
 */
function postJson({
  url,
  headers,
  body,
  signal,
}: {
  url: string;
  headers?: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
}) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
}

/** Creates licenses and validates license keys through the licensing API. */
export class LicenseManager extends Context.Service<
  LicenseManager,
  {
    createLicense(
      input: CreateLicenseInput,
    ): Effect.Effect<
      z.infer<typeof createLicenseResponseSchema>,
      LicenseCreationError
    >;
    /**
     * A fault that is neither the connection nor an error status (a malformed
     * API URL, a response that does not parse) is a defect carrying the
     * original error.
     */
    validateLicenseKey(
      input: ValidateLicenseInputKeySchema,
    ): Effect.Effect<
      z.infer<typeof validateLicenseKeyResponseSchema>,
      LicenseApiUnreachableError | LicenseApiResponseError
    >;
  }
>()("rallly/licensing/LicenseManager") {
  static readonly layer = Layer.succeed(
    LicenseManager,
    LicenseManager.of({
      createLicense: Effect.fn("LicenseManager.createLicense")(
        function* (input) {
          const { apiUrl, authToken } = yield* LicenseApiConfig;

          return yield* Effect.tryPromise({
            try: async (signal) => {
              // Checked per call: self-hosted instances build this layer too.
              if (!authToken) {
                throw new Error("Licensing API auth token is not configured.");
              }

              const res = await postJson({
                url: `${apiUrl}/licenses`,
                headers: { Authorization: `Bearer ${authToken}` },
                body: input,
                signal,
              });

              if (!res.ok) {
                throw new Error("Failed to create license.");
              }
              return createLicenseResponseSchema.parse(await res.json());
            },
            catch: (cause) => new LicenseCreationError({ cause }),
          });
        },
      ),

      validateLicenseKey: Effect.fn("LicenseManager.validateLicenseKey")(
        function* (input) {
          const { apiUrl } = yield* LicenseApiConfig;

          const res = yield* Effect.tryPromise({
            try: (signal) =>
              postJson({
                url: `${apiUrl}/licenses/actions/validate-key`,
                body: input,
                signal,
              }),
            catch: (error) => error,
          }).pipe(
            Effect.catch((error) => {
              const failure = describeFetchFailure(error);

              if (!failure) {
                return Effect.die(error);
              }

              logger.error(
                { reason: failure.reason, code: failure.code, apiUrl },
                failure.message,
              );
              return Effect.fail(
                new LicenseApiUnreachableError({ ...failure, cause: error }),
              );
            }),
          );

          if (!res.ok) {
            const text = yield* Effect.promise(() => res.text());
            let data: unknown = text;
            try {
              data = JSON.parse(text);
            } catch {
              // Non-JSON error response (e.g. HTML from a proxy) — keep raw text
            }
            logger.error({ data }, "License validation failed");
            return yield* new LicenseApiResponseError({
              message: "Failed to validate license",
              cause: data,
            });
          }

          return yield* Effect.promise(async () =>
            validateLicenseKeyResponseSchema.parse(await res.json()),
          );
        },
      ),
    }),
  );
}
