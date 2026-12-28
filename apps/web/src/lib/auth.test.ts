import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn(), cookies: vi.fn() }));

// The auth config is read once at import, so the captcha keys must be in the
// environment before the module loads.
describe("captcha on the login code endpoint", () => {
  let handler: (request: Request) => Promise<Response>;

  beforeAll(async () => {
    // Env validation refuses to serve server variables where `window` exists.
    vi.stubEnv("SKIP_ENV_VALIDATION", "1");
    vi.stubEnv("DATABASE_URL", "postgres://unused:unused@localhost:1/unused");
    vi.stubEnv("SECRET_PASSWORD", "a".repeat(32));
    vi.stubEnv("NEXT_PUBLIC_BASE_URL", "http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-key");
    handler = (await import("./auth")).authLib.handler;
  });

  it("refuses to send a code without a captcha token", async () => {
    const response = await handler(
      new Request(
        "http://localhost:3000/api/better-auth/email-otp/send-verification-otp",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({ email: "a@example.com", type: "sign-in" }),
        },
      ),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  });
});
