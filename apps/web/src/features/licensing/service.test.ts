import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `@/env` validates at import and refuses to run under jsdom. The values the
// service reads come from `LicenseApiConfig`.
vi.mock("@/env", () => ({ env: {} }));

import {
  LicenseApiConfig,
  LicenseApiResponseError,
  LicenseApiUnreachableError,
  LicenseCreationError,
  LicenseManager,
} from "./service";

const apiUrl = "https://example.test/v1";
const key = "RLYV4-AAAA-BBBB-CCCC-DDDD-00199";

const validate = () =>
  LicenseManager.use((manager) => manager.validateLicenseKey({ key })).pipe(
    Effect.provide(LicenseManager.layer),
    Effect.provideService(LicenseApiConfig, { apiUrl }),
  );

const create = (authToken?: string) =>
  LicenseManager.use((manager) =>
    manager.createLicense({ type: "PLUS", seats: 5, idempotencyKey: "cs_1" }),
  ).pipe(
    Effect.provide(LicenseManager.layer),
    Effect.provideService(LicenseApiConfig, { apiUrl, authToken }),
  );

const mockFetch = () => vi.spyOn(globalThis, "fetch");

/** The defect an Effect died with, or undefined when it did not die. */
async function defectOf(effect: Effect.Effect<unknown, unknown>) {
  const exit = await Effect.runPromiseExit(effect);
  return Exit.isFailure(exit) && Cause.hasDies(exit.cause)
    ? Cause.squash(exit.cause)
    : undefined;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A thrown fetch skips the response-status branch entirely, so before this was
 * handled a TLS failure behind a corporate proxy logged nothing and surfaced as
 * a bare "internal server error" — indistinguishable from the licensing service
 * being down. The codes below are the real ones Node reports; they were
 * captured by calling the corresponding badssl.com endpoints.
 */
describe("validateLicenseKey network failures", () => {
  const fetchError = (code: string) =>
    Object.assign(new TypeError("fetch failed"), { cause: { code } });

  async function attempt(thrown: unknown) {
    mockFetch().mockRejectedValue(thrown);
    const error = await Effect.runPromise(Effect.flip(validate()));
    expect(error).toBeInstanceOf(LicenseApiUnreachableError);
    expect(error.cause).toBe(thrown);
    return error as LicenseApiUnreachableError;
  }

  it.each([
    ["DEPTH_ZERO_SELF_SIGNED_CERT"],
    ["SELF_SIGNED_CERT_IN_CHAIN"],
    ["CERT_HAS_EXPIRED"],
    ["ERR_TLS_CERT_ALTNAME_INVALID"],
  ])("names the certificate as the cause for %s", async (code) => {
    const error = await attempt(fetchError(code));

    // The remedy has to reach the operator: the toast is generic, so the
    // message is the only place the CA hint can live.
    expect(error.message).toContain("NODE_EXTRA_CA_CERTS");
    expect(error).toMatchObject({ reason: "tls", code });
  });

  it("does not blame certificates for a DNS failure", async () => {
    const error = await attempt(fetchError("ENOTFOUND"));

    expect(error.message).toContain("Could not reach");
    expect(error.message).not.toContain("NODE_EXTRA_CA_CERTS");
    expect(error).toMatchObject({ reason: "network", code: "ENOTFOUND" });
  });

  it("reports a timeout distinctly", async () => {
    const error = await attempt(
      new DOMException("aborted due to timeout", "TimeoutError"),
    );

    expect(error.message).toContain("did not respond");
    expect(error.message).not.toContain("NODE_EXTRA_CA_CERTS");
    expect(error).toMatchObject({ reason: "timeout", code: "TIMEOUT" });
  });

  it("aborts the request at the 30 second limit", async () => {
    const limit = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(limit.signal);
    mockFetch().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener("abort", () => reject(signal.reason));
          limit.abort(new DOMException("timed out", "TimeoutError"));
        }),
    );

    const error = await Effect.runPromise(Effect.flip(validate()));

    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(error).toMatchObject({ reason: "timeout" });
  });

  it("dies with errors it cannot classify rather than mislabelling them", async () => {
    const bug = new RangeError("something else entirely");
    mockFetch().mockRejectedValue(bug);

    expect(await defectOf(validate())).toBe(bug);
  });

  it("dies with a TypeError that isn't a transport failure", async () => {
    // A malformed LICENSE_API_URL throws this exact shape. Treating it as a
    // network failure would send an operator to debug connectivity when the
    // problem is their configuration.
    const badUrl = Object.assign(
      new TypeError("Failed to parse URL from not-a-url/v1"),
      { cause: { code: "ERR_INVALID_URL" } },
    );
    mockFetch().mockRejectedValue(badUrl);

    expect(await defectOf(validate())).toBe(badUrl);
  });
});

describe("validateLicenseKey responses", () => {
  it.each([
    ["JSON", '{"error":"nope"}', { error: "nope" }],
    ["HTML", "<h1>Bad gateway</h1>", "<h1>Bad gateway</h1>"],
  ])("fails with the %s body of an error status", async (_, body, cause) => {
    mockFetch().mockResolvedValue(new Response(body, { status: 502 }));

    const error = await Effect.runPromise(Effect.flip(validate()));

    expect(error).toBeInstanceOf(LicenseApiResponseError);
    expect(error.message).toBe("Failed to validate license");
    expect(error.cause).toEqual(cause);
  });

  it("dies with the parse error of a malformed success response", async () => {
    mockFetch().mockResolvedValue(new Response("not json"));

    expect(await defectOf(validate())).toMatchObject({ name: "SyntaxError" });
  });
});

describe("createLicense", () => {
  it("sends the token and returns the key", async () => {
    const fetch = mockFetch().mockResolvedValue(
      Response.json({ data: { key } }),
    );

    expect(await Effect.runPromise(create("secret"))).toEqual({
      data: { key },
    });
    expect(fetch).toHaveBeenCalledWith(
      `${apiUrl}/licenses`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer secret" }),
      }),
    );
  });

  it("fails without a token and sends nothing", async () => {
    const fetch = mockFetch();

    const error = await Effect.runPromise(Effect.flip(create()));

    expect(error).toBeInstanceOf(LicenseCreationError);
    expect(error.cause).toMatchObject({
      message: "Licensing API auth token is not configured.",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the original error of a failed request", async () => {
    const thrown = new TypeError("fetch failed");
    mockFetch().mockRejectedValue(thrown);

    const error = await Effect.runPromise(Effect.flip(create("secret")));

    expect(error.cause).toBe(thrown);
  });

  it("fails on an error status", async () => {
    mockFetch().mockResolvedValue(new Response("", { status: 500 }));

    const error = await Effect.runPromise(Effect.flip(create("secret")));

    expect(error.cause).toMatchObject({ message: "Failed to create license." });
  });
});
