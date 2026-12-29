import { Effect } from "effect";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import { Database } from "@/lib/effect/db";
import { GoogleAuth } from "./service";

vi.mock("@/env", () => ({
  env: {
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    SECRET_PASSWORD: "abcdef1234567890abcdef1234567890",
  },
}));

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

// Google's client keeps the first fetch it finds, so every test shares one.
const fetchMock = vi.fn<typeof fetch>();
const updateMany = vi.fn<(args: unknown) => Promise<unknown>>();

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
});

beforeEach(() => {
  fetchMock
    .mockReset()
    .mockImplementation(async () =>
      respond(200, { access_token: "new", expires_in: 3600 }),
    );
  updateMany.mockReset().mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const updatedAt = new Date("2026-07-01T09:00:00Z");

const signIn = (expiresAt: Date) =>
  Effect.gen(function* () {
    const googleAuth = yield* GoogleAuth;
    const client = yield* googleAuth.signIn({
      id: "credential",
      type: "oauth",
      provider: "google",
      secret: { accessToken: "current", refreshToken: "refresh", scopes: [] },
      scopes: ["calendar"],
      expiresAt,
      updatedAt,
    });
    return client.credentials;
  }).pipe(
    Effect.provide(GoogleAuth.layer),
    Effect.provide(
      Database.layer(() => ({ credential: { updateMany } }) as never),
    ),
  );

const inMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * 60 * 1000);

it("uses a token that is still fresh as it is", async () => {
  const credentials = await Effect.runPromise(signIn(inMinutes(30)));
  expect(credentials.access_token).toBe("current");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(updateMany).not.toHaveBeenCalled();
});

it("refreshes an expired token and saves it", async () => {
  const credentials = await Effect.runPromise(signIn(inMinutes(-1)));
  expect(credentials).toMatchObject({
    access_token: "new",
    refresh_token: "refresh",
  });
  expect(updateMany).toHaveBeenCalledWith({
    where: { id: "credential", updatedAt },
    data: expect.objectContaining({
      scopes: ["calendar"],
      expiresAt: expect.any(Date),
    }),
  });
});

it("goes on with the new token when saving it fails", async () => {
  updateMany.mockRejectedValue(new Error("No connection"));
  const credentials = await Effect.runPromise(signIn(inMinutes(-1)));
  expect(credentials.access_token).toBe("new");
});

it("goes on with the new token when saving it hangs", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  updateMany.mockReturnValue(new Promise(() => {}));
  const credentials = Effect.runPromise(signIn(inMinutes(-1)));
  await vi.waitFor(() => expect(updateMany).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(3_000);
  expect((await credentials).access_token).toBe("new");
});

// Calendars and conferencing both read this answer to ask for a reconnect.
it("fails with Google's answer when the user removed access", async () => {
  fetchMock.mockImplementation(async () =>
    respond(400, { error: "invalid_grant" }),
  );
  const error = await Effect.runPromise(Effect.flip(signIn(inMinutes(-1))));
  expect(error).toMatchObject({
    _tag: "GoogleAuthError",
    cause: { response: { status: 400, data: { error: "invalid_grant" } } },
  });
});
