import { decrypt } from "@rallly/utils/encryption";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Database } from "@/lib/effect/db";
import { MicrosoftAuth } from "./service";

const SECRET_PASSWORD = vi.hoisted(() => "abcdef1234567890abcdef1234567890");
vi.mock("@/env", () => ({
  env: {
    MICROSOFT_CLIENT_ID: "id",
    MICROSOFT_CLIENT_SECRET: "secret",
    SECRET_PASSWORD,
  },
}));

const fetchMock = vi.fn<typeof fetch>();
const updateMany =
  vi.fn<(args: { data: { secret: string } }) => Promise<unknown>>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async () =>
    Response.json({
      access_token: "new",
      refresh_token: "rotated",
      expires_in: 3600,
      scope: "Calendars.ReadBasic",
    }),
  );
  updateMany.mockReset().mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const updatedAt = new Date("2026-07-01T09:00:00Z");
const grantedScopes = ["OnlineMeetings.ReadWrite", "Calendars.ReadBasic"];

const getAccessToken = ({
  tokenScopes,
  expiresInMinutes = 30,
}: {
  tokenScopes: string[];
  expiresInMinutes?: number;
}) =>
  MicrosoftAuth.use((auth) =>
    auth.getAccessToken({
      credential: {
        id: "credential",
        type: "oauth",
        provider: "microsoft",
        secret: {
          accessToken: "current",
          refreshToken: "refresh",
          scopes: tokenScopes,
        },
        scopes: grantedScopes,
        expiresAt: new Date(Date.now() + expiresInMinutes * 60_000),
        updatedAt,
      },
      scopes: ["Calendars.ReadBasic"],
      authority: "common",
    }),
  ).pipe(
    Effect.provide(MicrosoftAuth.layer),
    Effect.provide(
      Database.layer(() => ({ credential: { updateMany } }) as never),
    ),
  );

it("uses a fresh token made for these scopes", async () => {
  expect(
    await Effect.runPromise(
      getAccessToken({ tokenScopes: ["Calendars.ReadBasic"] }),
    ),
  ).toBe("current");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("replaces a fresh token that was made for Teams, and keeps both grants", async () => {
  expect(
    await Effect.runPromise(
      getAccessToken({ tokenScopes: ["OnlineMeetings.ReadWrite"] }),
    ),
  ).toBe("new");
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe(
    "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  );
  expect(String(init?.body)).toContain("scope=Calendars.ReadBasic");
  expect(updateMany).toHaveBeenCalledWith({
    where: { id: "credential", updatedAt },
    data: expect.objectContaining({ scopes: grantedScopes }),
  });
  const secret = updateMany.mock.calls[0]?.[0].data.secret ?? "";
  expect(JSON.parse(decrypt(secret, SECRET_PASSWORD))).toMatchObject({
    accessToken: "new",
    refreshToken: "rotated",
    scopes: ["Calendars.ReadBasic"],
  });
});

it("fails with Microsoft's answer when the grant is gone", async () => {
  fetchMock.mockImplementation(async () =>
    Response.json({ error: "invalid_grant" }, { status: 400 }),
  );
  const error = await Effect.runPromise(
    Effect.flip(
      getAccessToken({
        tokenScopes: ["Calendars.ReadBasic"],
        expiresInMinutes: -1,
      }),
    ),
  );
  expect(error).toMatchObject({
    _tag: "MicrosoftAuthError",
    cause: { code: "invalid_grant" },
  });
});
