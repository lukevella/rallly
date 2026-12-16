import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

const request = (method: string, path: string) =>
  new NextRequest(new URL(path, "https://app.rallly.co"), { method });

describe("proxy", () => {
  it.each([
    "/invite/abc123",
    "/poll/abc123",
    "/unsubscribe/token",
  ])("answers HEAD %s without rendering", async (path) => {
    const res = await proxy(request("HEAD", path));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBeNull();
  });

  it.each([
    "/poll/abc123/edit",
    "/",
    "/settings/profile",
  ])("renders HEAD %s", async (path) => {
    const res = await proxy(request("HEAD", path));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("renders GET /invite/abc123 and tells the page its path", async () => {
    const res = await proxy(request("GET", "/invite/abc123"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("x-middleware-request-x-pathname")).toBe(
      "/invite/abc123",
    );
  });

  it("sets the locale cookie on GET but not on a server action", async () => {
    const page = await proxy(request("GET", "/login"));
    expect(page.cookies.get("rallly_locale")?.value).toBe("en");
    const action = await proxy(request("POST", "/login"));
    expect(action.cookies.getAll()).toEqual([]);
  });
});

describe("proxy on the API host", () => {
  const apiRequest = (path: string) =>
    new NextRequest(new URL(path, "https://api.rallly.co"));

  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "https://api.rallly.co");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers / with a pointer to the API", async () => {
    const res = await proxy(apiRequest("/"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      baseUrl: "https://api.rallly.co/v1",
      docs: "https://support.rallly.co/api-reference/introduction",
    });
  });

  it.each([
    "/login",
    "/poll/abc123",
    "/settings/profile",
  ])("does not render the app at %s", async (path) => {
    const res = await proxy(apiRequest(path));
    expect(res.status).toBe(404);
    expect(res.headers.get("x-middleware-next")).toBeNull();
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  });

  it("still renders the app on the app host", async () => {
    const res = await proxy(request("GET", "/"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy matcher", () => {
  const matches = (url: string) =>
    unstable_doesMiddlewareMatch({ config, url });

  it.each([
    "/",
    "/login",
    "/invite/abc123",
    "/invite/a.b",
    "/poll/a.b/edit",
    "/e/a.b",
  ])("covers the page %s", (path) => {
    expect(matches(path)).toBe(true);
  });

  it.each([
    "/favicon.ico",
    "/manifest.json",
    "/static/logo.svg",
    "/images/rallly-logo-mark.png",
    "/locales/en/app.json",
    "/_next/static/chunks/a.js",
    "/api/status",
    "/v1/polls",
  ])("skips %s", (path) => {
    expect(matches(path)).toBe(false);
  });
});
