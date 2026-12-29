import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdateCheckConfig, UpdateChecker } from "./service";

vi.mock("@/env", () => ({ env: {} }));

const release = {
  latest: "v4.6.0",
  url: "https://example.com/v4.6.0",
  publishedAt: "2026-12-01T00:00:00Z",
};

const check = (config: { version?: string; apiBaseUrl?: string } = {}) =>
  UpdateChecker.use((checker) => checker.check({ instanceId: "i_1" })).pipe(
    Effect.provide(UpdateChecker.layer),
    Effect.provideService(UpdateCheckConfig, {
      version: "4.5.1",
      apiBaseUrl: "https://api.example.com",
      ...config,
    }),
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("UpdateChecker", () => {
  it("asks for the running version and keeps the answer for an hour", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json(release));

    const result = await Effect.runPromise(check());

    expect(result).toMatchObject({
      status: "update-available",
      latest: "v4.6.0",
    });
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://api.example.com/api/updates?version=4.5.1&instanceId=i_1",
    );
    expect(init).toMatchObject({ next: { revalidate: 3600 } });
  });

  it.each([
    { name: "version", config: { version: undefined } },
    { name: "API URL", config: { apiBaseUrl: undefined } },
  ])("sends nothing without a known $name", async ({ config }) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await Effect.runPromise(check(config))).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "an error status",
      respond: async () => new Response(null, { status: 502 }),
    },
    {
      name: "an unexpected body",
      respond: async () => Response.json({ latest: 4 }),
    },
    {
      name: "a body that is not JSON",
      respond: async () => new Response("<html>"),
    },
    {
      name: "a network failure",
      respond: () => Promise.reject(new TypeError("fetch failed")),
    },
  ])("answers null on $name", async ({ respond }) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(respond);
    expect(await Effect.runPromise(check())).toBeNull();
  });

  it("cancels the request and answers null after 3 seconds", async () => {
    let signal: AbortSignal | null | undefined;
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((_, init) => {
      signal = init?.signal;
      markStarted();
      return new Promise(() => {});
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(check());
        yield* Effect.promise(() => started);
        yield* TestClock.adjust("2 seconds");
        expect(signal?.aborted).toBe(false);
        yield* TestClock.adjust("1 second");
        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(signal?.aborted).toBe(true);
    expect(result).toBeNull();
  });
});
