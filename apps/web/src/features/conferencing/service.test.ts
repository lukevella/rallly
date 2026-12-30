import { Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CredentialsInfo } from "@/features/credentials/data";
import {
  GoogleAuth,
  GoogleAuthError,
} from "@/features/credentials/google/service";
import { MicrosoftAuth } from "@/features/credentials/microsoft/service";
import { Database } from "@/lib/effect/db";
import { MICROSOFT_TEAMS_SCOPES } from "./constants";
import type { ConferencingProvider } from "./schema";
import { ConferencingMeetings, parseGoogleError } from "./service";
import { GOOGLE_MEET_SCOPE } from "./utils";

vi.mock("@/env", () => ({
  env: {
    ZOOM_CLIENT_ID: "id",
    ZOOM_CLIENT_SECRET: "secret",
    SECRET_PASSWORD: "abcdef1234567890abcdef1234567890",
  },
}));

const stored = vi.hoisted(() => ({
  connection: vi.fn(),
  credential: vi.fn(),
}));
vi.mock("./data", () => ({
  getConferencingConnectionForProvider: stored.connection,
}));
vi.mock("@/features/credentials/data", () => ({
  loadCredential: stored.credential,
}));

const meetingsUrl = "https://graph.microsoft.com/v1.0/me/onlineMeetings";

function respond(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
  });
}

function stubFetch(...outcomes: Array<Response | { rejects: unknown }>) {
  const fetchStub = vi.fn();
  for (const outcome of outcomes) {
    if ("rejects" in outcome) {
      fetchStub.mockRejectedValueOnce(outcome.rejects);
    } else {
      fetchStub.mockResolvedValueOnce(outcome);
    }
  }
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

const signIn = vi.fn<GoogleAuth["Service"]["signIn"]>();
const update = vi.fn<(args: unknown) => Promise<unknown>>();

function run<A, E>(
  use: (
    meetings: ConferencingMeetings["Service"],
  ) => Effect.Effect<A, E, Database>,
) {
  return Effect.runPromise(
    ConferencingMeetings.use(use).pipe(
      Effect.provide(
        ConferencingMeetings.layerNoDeps.pipe(
          Layer.provide([
            Layer.succeed(GoogleAuth, GoogleAuth.of({ signIn })),
            MicrosoftAuth.layer,
          ]),
        ),
      ),
      Effect.provide(
        Database.layer(() => ({ credential: { update } }) as never),
      ),
    ),
  );
}

const checkTeamsHost = () =>
  run((meetings) => meetings.checkTeamsHost({ accessToken: "token" }));

const createMeeting = (provider: ConferencingProvider) =>
  run((meetings) =>
    meetings
      .create({
        userId: "user",
        provider,
        title: "Standup",
        start: new Date("2026-07-01T09:00:00Z"),
        end: new Date("2026-07-01T09:30:00Z"),
      })
      .pipe(
        Effect.catchTag("ConferencingMeetingError", ({ provider, reason }) =>
          Effect.succeed({ failed: provider, reason }),
        ),
      ),
  );

function credential({
  expiresAt,
  scopes = [],
}: {
  expiresAt: Date;
  scopes?: string[];
}): CredentialsInfo {
  return {
    id: "credential",
    type: "oauth",
    provider: "zoom",
    secret: { accessToken: "current", refreshToken: "refresh", scopes },
    scopes,
    expiresAt,
    updatedAt: new Date(),
  };
}

const fresh = () => new Date(Date.now() + 60 * 60_000);
const expired = () => new Date(Date.now() - 60_000);

beforeEach(() => {
  stored.connection.mockReset().mockResolvedValue({
    id: "connection",
    credentialId: "credential",
  });
  stored.credential
    .mockReset()
    .mockResolvedValue(credential({ expiresAt: fresh() }));
  update.mockReset().mockResolvedValue({});
  signIn.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const zoomMeeting = { id: 123, join_url: "https://zoom.us/j/123" };
const newTokens = {
  access_token: "new",
  refresh_token: "rotated",
  expires_in: 3600,
};

describe("create", () => {
  it("creates a meeting with a token that is still fresh", async () => {
    const fetchStub = stubFetch(respond(201, zoomMeeting));

    expect(await createMeeting("zoom")).toMatchObject({ provider: "zoom" });
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0]?.[1]).toMatchObject({
      headers: { Authorization: "Bearer current" },
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("saves refreshed tokens before it creates the meeting", async () => {
    stored.credential.mockResolvedValue(credential({ expiresAt: expired() }));
    const fetchStub = stubFetch(
      respond(200, newTokens),
      respond(201, zoomMeeting),
    );
    let requestsBeforeSave = 0;
    update.mockImplementation(async () => {
      requestsBeforeSave = fetchStub.mock.calls.length;
    });

    expect(await createMeeting("zoom")).toMatchObject({ provider: "zoom" });
    expect(requestsBeforeSave).toBe(1);
    expect(fetchStub.mock.calls[1]?.[1]).toMatchObject({
      headers: { Authorization: "Bearer new" },
    });
  });

  it("creates no meeting when the refreshed tokens can't be saved", async () => {
    stored.credential.mockResolvedValue(credential({ expiresAt: expired() }));
    const fetchStub = stubFetch(respond(200, newTokens));
    update.mockRejectedValue(new Error("connection refused"));

    expect(await createMeeting("zoom")).toEqual({
      failed: "zoom",
      reason: "provider_error",
    });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("saves the tokens but creates no meeting once the caller timed out", async () => {
    stored.credential.mockResolvedValue(credential({ expiresAt: expired() }));
    const fetchStub = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return respond(200, newTokens);
    });
    vi.stubGlobal("fetch", fetchStub);

    await run((meetings) =>
      meetings
        .create({
          userId: "user",
          provider: "zoom",
          title: "Standup",
          start: new Date(),
          end: new Date(),
        })
        .pipe(Effect.timeoutOption("10 millis")),
    );

    expect(update).toHaveBeenCalledOnce();
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("asks for a new connection when there is none", async () => {
    stored.connection.mockResolvedValue(null);
    expect(await createMeeting("zoom")).toEqual({
      failed: "zoom",
      reason: "not_connected",
    });
  });

  it("asks for a new connection when the grant is gone", async () => {
    stored.credential.mockResolvedValue(credential({ expiresAt: expired() }));
    stubFetch(respond(400, { error: "invalid_grant" }));
    expect(await createMeeting("zoom")).toEqual({
      failed: "zoom",
      reason: "not_connected",
    });
  });

  it("asks for a new connection when Google's grant is gone", async () => {
    stored.credential.mockResolvedValue(
      credential({ expiresAt: fresh(), scopes: [GOOGLE_MEET_SCOPE] }),
    );
    const cause = Object.assign(new Error("invalid_grant"), {
      response: { status: 400, data: { error: "invalid_grant" } },
    });
    signIn.mockReturnValue(Effect.fail(new GoogleAuthError({ cause })));
    expect(await createMeeting("meet")).toEqual({
      failed: "meet",
      reason: "not_connected",
    });
  });

  it("does not sign in to Google without the Meet permission", async () => {
    expect(await createMeeting("meet")).toEqual({
      failed: "meet",
      reason: "missing_permission",
    });
    expect(signIn).not.toHaveBeenCalled();
  });

  it("tells a Teams refusal from an outage", async () => {
    stored.credential.mockResolvedValue(
      credential({ expiresAt: fresh(), scopes: MICROSOFT_TEAMS_SCOPES }),
    );
    stubFetch(respond(403), respond(503));
    expect(await createMeeting("teams")).toEqual({
      failed: "teams",
      reason: "cannot_host",
    });
    expect(await createMeeting("teams")).toEqual({
      failed: "teams",
      reason: "provider_error",
    });
  });
});

describe("revokeZoomToken", () => {
  const revoke = (expiresAt: Date) =>
    run((meetings) =>
      meetings.revokeZoomToken({ credential: credential({ expiresAt }) }),
    );

  it("exchanges an expired token first and does not save the new one", async () => {
    const fetchStub = stubFetch(respond(200, newTokens), respond(200, {}));
    await revoke(expired());
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(String(fetchStub.mock.calls[1]?.[1]?.body)).toContain("token=new");
    expect(update).not.toHaveBeenCalled();
  });

  it("does not fail when Zoom can't be reached", async () => {
    stubFetch({ rejects: new Error("network") });
    await expect(revoke(fresh())).resolves.toBeUndefined();
  });
});

describe("checkTeamsHost", () => {
  it("creates a test meeting and deletes it again", async () => {
    const fetchStub = stubFetch(
      respond(201, { id: "meeting/1" }),
      respond(204),
    );

    expect(await checkTeamsHost()).toEqual({
      ok: true,
    });
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(fetchStub.mock.calls[0]?.[0]).toBe(meetingsUrl);
    expect(fetchStub.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
    expect(fetchStub.mock.calls[1]?.[0]).toBe(`${meetingsUrl}/meeting%2F1`);
    expect(fetchStub.mock.calls[1]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("refuses an account Microsoft will not create a meeting for", async () => {
    const fetchStub = stubFetch(
      respond(400, { error: { code: "BadRequest" } }),
    );

    expect(await checkTeamsHost()).toEqual({
      ok: false,
      reason: "refused",
    });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("still refuses when the refusal's body cannot be read", async () => {
    const refusal = respond(403);
    vi.spyOn(refusal, "text").mockRejectedValue(
      new DOMException("The operation timed out.", "TimeoutError"),
    );
    stubFetch(refusal);

    expect(await checkTeamsHost()).toEqual({
      ok: false,
      reason: "refused",
    });
  });

  it("is inconclusive when Microsoft is unavailable or throttling", async () => {
    stubFetch(respond(503));
    expect(await checkTeamsHost()).toEqual({
      ok: false,
      reason: "inconclusive",
    });

    stubFetch(respond(429));
    expect(await checkTeamsHost()).toEqual({
      ok: false,
      reason: "inconclusive",
    });
  });

  it("is inconclusive when the request never completes", async () => {
    stubFetch({
      rejects: new DOMException("The operation timed out.", "TimeoutError"),
    });

    expect(await checkTeamsHost()).toEqual({
      ok: false,
      reason: "inconclusive",
    });
  });

  it("bounds both requests with an abort signal", async () => {
    const fetchStub = stubFetch(respond(201, { id: "1" }), respond(204));

    await checkTeamsHost();

    expect(fetchStub.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(fetchStub.mock.calls[1]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries the delete once and still reports the account as able", async () => {
    const fetchStub = stubFetch(
      respond(201, { id: "1" }),
      respond(503),
      respond(204),
    );

    expect(await checkTeamsHost()).toEqual({
      ok: true,
    });
    expect(fetchStub).toHaveBeenCalledTimes(3);
  });

  it("reports the account as able even when the delete keeps failing", async () => {
    const fetchStub = stubFetch(
      respond(201, { id: "1" }),
      { rejects: new Error("network") },
      respond(500),
    );

    expect(await checkTeamsHost()).toEqual({
      ok: true,
    });
    expect(fetchStub).toHaveBeenCalledTimes(3);
  });
});

describe("parseGoogleError", () => {
  it("reads the code of a failed token refresh", () => {
    const error = Object.assign(new Error("invalid_grant"), {
      response: {
        status: 400,
        data: {
          error: "invalid_grant",
          error_description: "Token has been expired or revoked.",
        },
      },
    });
    expect(parseGoogleError(error)).toEqual({
      status: 400,
      code: "invalid_grant",
    });
  });

  it("reads the code and reason of a refused API call", () => {
    const error = Object.assign(new Error("Permission denied"), {
      response: {
        status: 403,
        data: {
          error: {
            code: 403,
            message: "Permission denied",
            status: "PERMISSION_DENIED",
            details: [
              { "@type": "type.googleapis.com/google.rpc.Help" },
              {
                "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                reason: "SERVICE_DISABLED",
              },
            ],
          },
        },
      },
    });
    expect(parseGoogleError(error)).toEqual({
      status: 403,
      code: "PERMISSION_DENIED",
      reason: "SERVICE_DISABLED",
    });
  });

  it("keeps the status when the body is not a Google error", () => {
    const error = Object.assign(new Error("Bad gateway"), {
      response: { status: 502, data: "<html></html>" },
    });
    expect(parseGoogleError(error)).toEqual({ status: 502 });
  });

  it("returns null for an error that carries no response", () => {
    expect(parseGoogleError(new Error("network"))).toBeNull();
    expect(parseGoogleError(undefined)).toBeNull();
  });
});
