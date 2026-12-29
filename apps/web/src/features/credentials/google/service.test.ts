import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createGoogleAuth, refreshGoogleAccessToken } from "./service";

vi.mock("@/env", () => ({
  env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
}));

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

// Google's client keeps the first fetch it finds, so every test shares one.
const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
});

beforeEach(() => {
  fetchMock.mockReset();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("refreshGoogleAccessToken", () => {
  it("returns the new token and when it expires", async () => {
    fetchMock.mockImplementation(async () =>
      respond(200, { access_token: "new", expires_in: 3600 }),
    );
    const before = Date.now();
    const tokens = await refreshGoogleAccessToken("refresh");
    expect(tokens.accessToken).toBe("new");
    expect(tokens.expiresAt?.getTime()).toBeGreaterThanOrEqual(
      before + 3600 * 1000,
    );
  });

  // Calendars and conferencing both read this answer to ask for a reconnect.
  it("keeps Google's answer when the user removed access", async () => {
    fetchMock.mockImplementation(async () =>
      respond(400, { error: "invalid_grant" }),
    );
    await expect(refreshGoogleAccessToken("refresh")).rejects.toMatchObject({
      response: { status: 400, data: { error: "invalid_grant" } },
    });
  });
});

describe("createGoogleAuth", () => {
  it("uses a token that is still fresh as it is", async () => {
    const client = await createGoogleAuth({
      id: "credential",
      type: "oauth",
      provider: "google",
      secret: {
        accessToken: "current",
        refreshToken: "refresh",
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        scopes: [],
      },
      scopes: [],
      expiresAt: undefined,
      updatedAt: new Date(),
    });
    expect(client.credentials.access_token).toBe("current");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
