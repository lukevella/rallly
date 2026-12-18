import "server-only";

import { createLogger } from "@rallly/logger";
import { env } from "@/env";
import type {
  CreateLicenseInput,
  ValidateLicenseInputKeySchema,
} from "@/features/licensing/schema";
import {
  createLicenseResponseSchema,
  validateLicenseKeyResponseSchema,
} from "@/features/licensing/schema";
import { AppError } from "@/lib/errors/app-error";

const logger = createLogger("licensing/manager");

const REQUEST_TIMEOUT_MS = 30_000;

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

export class LicenseManager {
  apiUrl: string;
  authToken?: string;

  constructor({
    apiUrl = "https://licensing.rallly.co/api/licensing/v1",
    authToken,
  }: {
    apiUrl?: string;
    authToken?: string;
  }) {
    this.apiUrl = apiUrl;
    this.authToken = authToken;
  }
  async createLicense(input: CreateLicenseInput) {
    if (!this.authToken) {
      throw new Error("Licensing API auth token is not configured.");
    }

    const res = await fetch(`${this.apiUrl}/licenses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.authToken}`,
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error("Failed to create license.");
    }
    return createLicenseResponseSchema.parse(await res.json());
  }
  async validateLicenseKey(input: ValidateLicenseInputKeySchema) {
    let res: Response;
    try {
      res = await fetch(`${this.apiUrl}/licenses/actions/validate-key`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      // A thrown fetch never reaches the !res.ok branch below, so without this
      // the request failed with nothing logged at all and the operator saw a
      // bare "internal server error".
      const failure = describeFetchFailure(error);

      if (!failure) {
        throw error;
      }

      logger.error(
        { reason: failure.reason, code: failure.code, apiUrl: this.apiUrl },
        failure.message,
      );

      throw new AppError({
        code: "INTERNAL_SERVER_ERROR",
        cause: error,
        message: failure.message,
      });
    }

    if (!res.ok) {
      const text = await res.text();
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        // Non-JSON error response (e.g. HTML from a proxy) — keep raw text
      }
      logger.error({ data }, "License validation failed");
      throw new AppError({
        code: "INTERNAL_SERVER_ERROR",
        cause: data,
        message: "Failed to validate license",
      });
    }

    return validateLicenseKeyResponseSchema.parse(await res.json());
  }
}

export const licenseManager = new LicenseManager({
  apiUrl: env.LICENSE_API_URL,
  authToken: env.LICENSE_API_AUTH_TOKEN,
});
