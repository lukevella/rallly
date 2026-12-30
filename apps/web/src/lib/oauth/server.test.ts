import { flashCookieName } from "@/lib/flash/constants";
import { OAUTH_FLASH_KEY } from "@/lib/oauth/constants";
import { MicrosoftOAuthClient } from "@/lib/oauth/providers/microsoft";
import { OAuthIntegration } from "@/lib/oauth/server";
import type { OAuthEvent } from "@/lib/oauth/types";

const basePath = "/api/integrations";
const integrationId = "outlook-calendar";

function createHandler(
  tenant = "common",
  onEvent?: (event: OAuthEvent) => void,
) {
  return OAuthIntegration({
    basePath,
    onEvent,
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

async function start(
  handler: ReturnType<typeof createHandler>,
  flow: "admin-consent" | "auth",
) {
  const res = await handler(
    new Request(
      `http://localhost${basePath}/${flow}/${integrationId}?redirect=/settings/calendars`,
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

async function roundTrip(
  flow: "admin-consent" | "auth",
  params: Record<string, string>,
) {
  const events: OAuthEvent[] = [];
  const handler = createHandler("common", (event) => {
    events.push(event);
  });
  const { state, cookie } = await start(handler, flow);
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
    events,
  };
}

describe("admin consent", () => {
  it("sends the administrator to an authority that supports it", async () => {
    const { consentUrl } = await start(
      createHandler("common"),
      "admin-consent",
    );
    expect(consentUrl.pathname).toBe("/organizations/adminconsent");
  });

  it("keeps the tenant of a single tenant registration", async () => {
    const { consentUrl } = await start(
      createHandler("tenant-id"),
      "admin-consent",
    );
    expect(consentUrl.pathname).toBe("/tenant-id/adminconsent");
  });

  it("reports an approval", async () => {
    expect(
      await roundTrip("admin-consent", {
        admin_consent: "True",
        tenant: "tenant-id",
      }),
    ).toEqual({
      outcome: "admin_consent:outlook-calendar",
      location: "/settings/calendars",
      events: [{ type: "admin_consent_complete", integrationId }],
    });
  });

  it.each([
    { admin_consent: "True", error: "consent_required" },
    { error: "access_denied" },
  ])("reports a decline: %o", async (params) => {
    expect(
      await roundTrip("admin-consent", params as Record<string, string>),
    ).toEqual({
      outcome: "error:admin_consent_denied:outlook-calendar",
      location: "/settings/calendars",
      events: [
        {
          type: "admin_consent_fail",
          integrationId,
          reason: "admin_consent_denied",
          providerError: params.error,
        },
      ],
    });
  });

  it("does not report an approval it did not start", async () => {
    const { outcome } = await roundTrip("admin-consent", {
      admin_consent: "True",
      state: "forged",
    });
    expect(outcome).toBe("error:invalid_request:outlook-calendar");
  });
});

describe("connect", () => {
  const started = { type: "connection_start", integrationId };

  it("reports why the provider refused, without its description", async () => {
    const { events } = await roundTrip("auth", {
      error: "access_denied",
      error_description: "AADSTS65004: jessie@example.com declined.",
    });
    expect(events).toEqual([
      started,
      {
        type: "connection_fail",
        integrationId,
        reason: "provider_refused",
        providerError: "access_denied",
        providerErrorCode: "AADSTS65004",
      },
    ]);
  });

  it("drops an error that is not shaped like a code", async () => {
    const { events } = await roundTrip("auth", {
      error: "jessie@example.com",
      state: "forged",
    });
    expect(events).toEqual([
      started,
      { type: "connection_fail", integrationId, reason: "invalid_request" },
    ]);
  });

  it("reports a failed code exchange", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json(
        {
          error: "invalid_grant",
          error_description: "AADSTS70008: The code has expired.",
        },
        { status: 400 },
      ),
    );
    const { events, outcome } = await roundTrip("auth", { code: "code" });
    vi.unstubAllGlobals();
    expect(outcome).toBe("error:connection_failed:outlook-calendar");
    expect(events).toEqual([
      started,
      {
        type: "connection_fail",
        integrationId,
        reason: "connection_failed",
        providerError: "invalid_grant",
        providerErrorCode: "AADSTS70008",
      },
    ]);
  });
});
