import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: {} }));

import { t } from "./init";
import { createRateLimitMiddleware } from "./rate-limit";

describe("createRateLimitMiddleware", () => {
  const router = t.router({
    lookup: t.procedure
      .use(createRateLimitMiddleware("lookup", 2, "1 m"))
      .mutation(() => "ok"),
  });

  it("limits per identifier", async () => {
    const caller = router.createCaller({ identifier: "1.2.3.4" });
    await caller.lookup();
    await caller.lookup();
    await expect(caller.lookup()).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });

    const other = router.createCaller({ identifier: "5.6.7.8" });
    await expect(other.lookup()).resolves.toBe("ok");
  });

  it("does not limit callers with no identifier", async () => {
    const caller = router.createCaller({});
    for (let i = 0; i < 5; i++) {
      await expect(caller.lookup()).resolves.toBe("ok");
    }
  });

  it("limits per address whatever session the caller presents", async () => {
    const byIp = t.router({
      lookup: t.procedure
        .use(createRateLimitMiddleware("by-ip", 2, "1 m", { by: "ip" }))
        .mutation(() => "ok"),
    });
    const call = (identifier: string, ip: string) =>
      byIp.createCaller({ identifier, ip }).lookup();

    await call("session-1", "1.2.3.4");
    await call("session-2", "1.2.3.4");
    await expect(call("session-3", "1.2.3.4")).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    await expect(call("session-1", "5.6.7.8")).resolves.toBe("ok");
  });
});
