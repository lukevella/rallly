import { flashCookieName } from "@/lib/flash/constants";
import { OAUTH_FLASH_KEY } from "@/lib/oauth/constants";
import { MicrosoftOAuthClient } from "@/lib/oauth/providers/microsoft";
import { OAuthIntegration } from "@/lib/oauth/server";

const basePath = "/api/integrations";
const integrationId = "outlook-calendar";

function createHandler(tenant = "common") {
  return OAuthIntegration({
    basePath,
    getIntegration: ({ callbackUrl }) =>
      new MicrosoftOAuthClient({
        tenant,
        clientId: "client-id",
        clientSecret: "client-secret",
        callbackUrl,
        scopes: ["Calendars.ReadWrite"],
      }),
  }).handler;
}

function readCookies(res: Response) {
  return new Map(
    res.headers.getSetCookie().map((cookie) => {
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      return [
        pair.slice(0, separator),
        decodeURIComponent(pair.slice(separator + 1)),
      ] as const;
    }),
  );
}

async function startAdminConsent(handler: ReturnType<typeof createHandler>) {
  const res = await handler(
    new Request(
      `http://localhost${basePath}/admin-consent/${integrationId}?redirect=/settings/calendars`,
    ),
  );
  const consentUrl = new URL(res.headers.get("location") ?? "");
  return {
    consentUrl,
    state: consentUrl.searchParams.get("state") ?? "",
    cookie: [...readCookies(res)]
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join("; "),
  };
}

async function finishAdminConsent(params: Record<string, string>) {
  const handler = createHandler();
  const { state, cookie } = await startAdminConsent(handler);
  const query = new URLSearchParams({ state, ...params });
  const res = await handler(
    new Request(
      `http://localhost${basePath}/callback/${integrationId}?${query}`,
      { headers: { cookie } },
    ),
  );
  return {
    outcome: readCookies(res).get(flashCookieName(OAUTH_FLASH_KEY)),
    location: new URL(res.headers.get("location") ?? "").pathname,
  };
}

describe("admin consent", () => {
  it("sends the administrator to an authority that supports it", async () => {
    const { consentUrl } = await startAdminConsent(createHandler("common"));
    expect(consentUrl.pathname).toBe("/organizations/adminconsent");
  });

  it("keeps the tenant of a single tenant registration", async () => {
    const { consentUrl } = await startAdminConsent(createHandler("tenant-id"));
    expect(consentUrl.pathname).toBe("/tenant-id/adminconsent");
  });

  it("reports an approval", async () => {
    expect(
      await finishAdminConsent({ admin_consent: "True", tenant: "tenant-id" }),
    ).toEqual({
      outcome: "admin_consent:outlook-calendar",
      location: "/settings/calendars",
    });
  });

  it.each([
    { admin_consent: "True", error: "consent_required" },
    { error: "access_denied" },
  ])("reports a decline: %o", async (params) => {
    expect(await finishAdminConsent(params as Record<string, string>)).toEqual({
      outcome: "error:admin_consent_denied:outlook-calendar",
      location: "/settings/calendars",
    });
  });

  it("does not report an approval it did not start", async () => {
    const { outcome } = await finishAdminConsent({
      admin_consent: "True",
      state: "forged",
    });
    expect(outcome).toBe("error:invalid_request:outlook-calendar");
  });
});
