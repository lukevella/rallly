import "server-only";

import { meet as googleMeet } from "@googleapis/meet";
import { createLogger } from "@rallly/logger";
import { Context, Data, Effect, Layer } from "effect";
import { env } from "@/env";
import type { CredentialsInfo } from "@/features/credentials/data";
import { loadCredential } from "@/features/credentials/data";
import type { GoogleAuthClient } from "@/features/credentials/google/service";
import { GoogleAuth } from "@/features/credentials/google/service";
import { MicrosoftAuth } from "@/features/credentials/microsoft/service";
import { updateOAuthCredentialTokens } from "@/features/credentials/mutations";
import { isAccessTokenFresh } from "@/features/credentials/utils";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { fromPrisma } from "@/lib/effect/db";
import { OAuth2RequestError } from "@/lib/oauth/errors";
import { WebexOAuthClient } from "@/lib/oauth/providers/webex";
import { ZoomOAuthClient } from "@/lib/oauth/providers/zoom";
import { MICROSOFT_TEAMS_SCOPES, WEBEX_SCOPES } from "./constants";
import { getConferencingConnectionForProvider } from "./data";
import type { Conferencing, ConferencingProvider } from "./schema";
import {
  googleErrorSchema,
  meetSpaceResponseSchema,
  teamsMeetingProbeResponseSchema,
  teamsMeetingResponseSchema,
  webexMeetingResponseSchema,
  zoomMeetingResponseSchema,
} from "./schema";
import {
  canCreateMeetSpaces,
  formatWebexDateTime,
  getMicrosoftTeamsAuthority,
  getWebexMeetingWindow,
  isTeamsMeetingRefusal,
  meetSpaceToConferencing,
  teamsMeetingToConferencing,
  webexMeetingToConferencing,
  zoomMeetingToConferencing,
} from "./utils";

const logger = createLogger("conferencing/service");

export function parseGoogleError(error: unknown) {
  const parsed = googleErrorSchema.safeParse(error);
  if (!parsed.success) {
    return null;
  }
  const { status, data } = parsed.data.response;
  if (typeof data?.error === "string") {
    return { status, code: data.error };
  }
  return {
    status,
    code: data?.error.status,
    reason: data?.error.details?.find((detail) => detail.reason)?.reason,
  };
}

type MeetingDetails = {
  title: string;
  start: Date;
  end: Date;
  timeZone?: string | null;
};

/** No meeting was created. What the provider answered is already logged. */
export class ConferencingMeetingError extends Data.TaggedError(
  "ConferencingMeetingError",
)<{
  provider: ConferencingProvider;
  reason:
    | "not_connected"
    | "missing_permission"
    | "cannot_host"
    | "provider_error";
}> {}

export type TeamsHostCheckResult =
  | { ok: true }
  | { ok: false; reason: "refused" | "inconclusive" };

/** Creates meetings in a user's own account at a conferencing provider. */
export class ConferencingMeetings extends Context.Service<
  ConferencingMeetings,
  {
    /**
     * Mints a meeting link for a scheduled time. The organizer's own account
     * hosts the meeting, so the link inherits their provider settings.
     */
    create(
      params: {
        userId: string;
        provider: ConferencingProvider;
      } & MeetingDetails,
    ): Effect.Effect<
      Conferencing,
      ConferencingMeetingError | DatabaseError,
      Database
    >;
    /**
     * Proves at connect time that the account can host meetings, by creating
     * one and deleting it again, so a missing Teams license surfaces while the
     * user is looking at the connection rather than when they finalize a poll.
     * Graph meetings are never written to a calendar, so the user sees
     * nothing. Only a refusal blocks the connection; an outage, a timeout or a
     * throttle must not.
     */
    checkTeamsHost(params: {
      accessToken: string;
    }): Effect.Effect<TeamsHostCheckResult>;
    /**
     * Best effort: the tokens are already deleted locally, and a grant Zoom
     * still holds is one the user can remove from their own Zoom app list.
     */
    revokeZoomToken(params: {
      credential: CredentialsInfo;
    }): Effect.Effect<void>;
  }
>()("rallly/conferencing/ConferencingMeetings") {
  static readonly layerNoDeps = Layer.effect(
    ConferencingMeetings,
    Effect.gen(function* () {
      const googleAuth = yield* GoogleAuth;
      const microsoftAuth = yield* MicrosoftAuth;
      return ConferencingMeetings.of({
        create: Effect.fn("ConferencingMeetings.create")(function* ({
          userId,
          provider,
          ...details
        }) {
          const connection = yield* fromPrisma(() =>
            getConferencingConnectionForProvider({ userId, provider }),
          );
          const credential = connection
            ? yield* fromPrisma(() => loadCredential(connection.credentialId))
            : null;

          if (!connection || !credential) {
            return yield* new ConferencingMeetingError({
              provider,
              reason: "not_connected",
            });
          }

          // Connections made before the permission was checked at connect time.
          if (provider === "meet" && !canCreateMeetSpaces(credential.scopes)) {
            logger.warn(
              { userId, provider, connectionId: connection.id },
              "Google account is connected without the Meet permission",
            );
            return yield* new ConferencingMeetingError({
              provider,
              reason: "missing_permission",
            });
          }

          return yield* requestMeeting({
            googleAuth,
            microsoftAuth,
            provider,
            credential,
            details,
          }).pipe(
            Effect.mapError(
              ({ cause }) =>
                new ConferencingMeetingError({
                  provider,
                  reason: logMeetingFailure(cause, {
                    userId,
                    provider,
                    connectionId: connection.id,
                  }),
                }),
            ),
          );
        }),
        checkTeamsHost,
        revokeZoomToken,
      });
    }),
  );

  static readonly layer = ConferencingMeetings.layerNoDeps.pipe(
    Layer.provide([GoogleAuth.layer, MicrosoftAuth.layer]),
  );
}

/** A step towards a meeting failed; `cause` is the error as it was thrown. */
class ProviderRequestError extends Data.TaggedError("ProviderRequestError")<{
  cause: unknown;
}> {}

/**
 * Lifts one provider call. The signal aborts when the Effect is interrupted,
 * so a caller's timeout cancels the request.
 */
const callProvider = <A>(call: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: call,
    catch: (cause) => new ProviderRequestError({ cause }),
  });

// The sign-in and the create are separate Effects, because a timeout does not
// stop a promise that has started: a slow token refresh would go on to create
// a meeting nobody waits for.
const requestMeeting = Effect.fnUntraced(function* ({
  googleAuth,
  microsoftAuth,
  provider,
  credential,
  details,
}: {
  googleAuth: GoogleAuth["Service"];
  microsoftAuth: MicrosoftAuth["Service"];
  provider: ConferencingProvider;
  credential: CredentialsInfo;
  details: MeetingDetails;
}) {
  if (provider === "meet") {
    const auth = yield* googleAuth
      .signIn(credential)
      .pipe(
        Effect.mapError(({ cause }) => new ProviderRequestError({ cause })),
      );
    return yield* callProvider((signal) => createMeetSpace({ auth, signal }));
  }

  const accessToken =
    provider === "teams"
      ? yield* microsoftAuth
          .getAccessToken({
            credential,
            scopes: MICROSOFT_TEAMS_SCOPES,
            authority: getMicrosoftTeamsAuthority(env.MICROSOFT_TENANT_ID),
          })
          .pipe(
            Effect.mapError(({ cause }) => new ProviderRequestError({ cause })),
          )
      : yield* refreshTokenIfExpired({ provider, credential });
  const createMeeting = meetingRequests[provider];
  return yield* callProvider((signal) =>
    createMeeting({ ...details, accessToken, signal }),
  );
});

/** Logs why no meeting was created and says what the caller can tell. */
function logMeetingFailure(
  error: unknown,
  context: {
    userId: string;
    provider: ConferencingProvider;
    connectionId: string;
  },
): ConferencingMeetingError["reason"] {
  const googleError =
    context.provider === "meet" ? parseGoogleError(error) : null;
  // The grant is gone (expired after inactivity, password change, revoked
  // by the user or their admin); only reconnecting brings it back. Google's
  // own client refreshes the Meet token and throws its own error.
  if (
    (error instanceof OAuth2RequestError && error.code === "invalid_grant") ||
    googleError?.code === "invalid_grant"
  ) {
    logger.warn(context, "Conferencing grant is no longer valid");
    return "not_connected";
  }
  if (error instanceof TeamsMeetingRefusedError) {
    logger.warn(
      { err: error, ...context },
      "Microsoft account cannot host Teams meetings",
    );
    return "cannot_host";
  }
  // `err` is the key pino's default serializer expands; `error` logs as {}.
  // Sentry's scrubber can blank the whole of `err`, so Google's answer is
  // also logged in fields of its own.
  logger.error(
    {
      err: error,
      ...context,
      providerStatus: googleError?.status,
      providerCode: googleError?.code,
      providerReason: googleError?.reason,
    },
    "Failed to create conferencing meeting",
  );
  return "provider_error";
}

// Microsoft refused the request itself, which reconnecting does not fix: the
// account has no Teams license, never opened Teams, or a policy blocks it.
class TeamsMeetingRefusedError extends Error {
  status: number;
  constructor({ status, body }: { status: number; body: string }) {
    super(`Teams meeting creation refused with status ${status}: ${body}`);
    this.name = "TeamsMeetingRefusedError";
    this.status = status;
  }
}

const TEAMS_ONLINE_MEETINGS_URL =
  "https://graph.microsoft.com/v1.0/me/onlineMeetings";

type MeetingRequest = MeetingDetails & {
  accessToken: string;
  signal: AbortSignal;
};

function createOAuthClient(
  provider: Exclude<ConferencingProvider, "meet" | "teams">,
  credential: CredentialsInfo,
) {
  switch (provider) {
    case "zoom":
      if (!env.ZOOM_CLIENT_ID || !env.ZOOM_CLIENT_SECRET) {
        throw new Error("Zoom is not configured");
      }
      return new ZoomOAuthClient({
        clientId: env.ZOOM_CLIENT_ID,
        clientSecret: env.ZOOM_CLIENT_SECRET,
        scopes: credential.scopes,
      });
    case "webex":
      if (!env.WEBEX_CLIENT_ID || !env.WEBEX_CLIENT_SECRET) {
        throw new Error("Webex is not configured");
      }
      return new WebexOAuthClient({
        clientId: env.WEBEX_CLIENT_ID,
        clientSecret: env.WEBEX_CLIENT_SECRET,
        scopes: WEBEX_SCOPES,
      });
  }
}

/**
 * Zoom returns a new refresh token on every refresh, and the old one is dead
 * at once. The new pair is saved before anything else can
 * fail, and an interruption can't fall between the refresh and the save.
 */
const refreshTokenIfExpired = Effect.fnUntraced(function* ({
  provider,
  credential,
}: {
  provider: Exclude<ConferencingProvider, "meet" | "teams">;
  credential: CredentialsInfo;
}) {
  const { accessToken, refreshToken } = credential.secret;
  if (isAccessTokenFresh(credential) || !refreshToken) {
    return accessToken;
  }

  const tokens = yield* callProvider(async () =>
    createOAuthClient(provider, credential).refreshAccessToken(refreshToken),
  );
  yield* updateOAuthCredentialTokens({ id: credential.id, tokens }).pipe(
    Effect.mapError(({ cause }) => new ProviderRequestError({ cause })),
  );

  return tokens.accessToken;
}, Effect.uninterruptible);

const revokeZoomToken = Effect.fn("ConferencingMeetings.revokeZoomToken")(
  function* ({ credential }: { credential: CredentialsInfo }) {
    const { secret } = credential;
    if (!env.ZOOM_CLIENT_ID || !env.ZOOM_CLIENT_SECRET) {
      return;
    }

    const client = new ZoomOAuthClient({
      clientId: env.ZOOM_CLIENT_ID,
      clientSecret: env.ZOOM_CLIENT_SECRET,
      scopes: secret.scopes,
    });

    // Zoom rejects an expired access token, and they only live an hour, so
    // one that is stale, close to expiry or of unknown age is exchanged in
    // memory first, with the same margin refreshTokenIfExpired uses.
    const { refreshToken } = secret;
    const { accessToken } =
      !isAccessTokenFresh(credential) && refreshToken
        ? yield* callProvider(() => client.refreshAccessToken(refreshToken))
        : secret;
    yield* callProvider(() => client.revokeToken(accessToken));
  },
  Effect.catchTag("ProviderRequestError", ({ cause }) =>
    Effect.sync(() =>
      logger.warn({ err: cause }, "Failed to revoke Zoom token"),
    ),
  ),
);

async function createZoomMeeting({
  accessToken,
  title,
  start,
  end,
  timeZone,
  signal,
}: MeetingRequest): Promise<Conferencing> {
  const durationMinutes = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / 60_000),
  );
  const res = await fetch("https://api.zoom.us/v2/users/me/meetings", {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      topic: title,
      type: 2, // scheduled meeting
      start_time: start.toISOString(),
      duration: durationMinutes,
      ...(timeZone ? { timezone: timeZone } : {}),
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Zoom meeting creation failed with status ${res.status}: ${await res.text()}`,
    );
  }

  return zoomMeetingToConferencing(
    zoomMeetingResponseSchema.parse(await res.json()),
  );
}

// Rallly sends the invites, so Webex is told not to email anyone.
async function createWebexMeeting({
  accessToken,
  title,
  start,
  end,
  timeZone,
  signal,
}: MeetingRequest): Promise<Conferencing> {
  const window = getWebexMeetingWindow({ start, end, now: new Date() });
  const res = await fetch("https://webexapis.com/v1/meetings", {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: title.slice(0, 128),
      start: formatWebexDateTime({ date: window.start, timeZone }),
      end: formatWebexDateTime({ date: window.end, timeZone }),
      sendEmail: false,
      ...(timeZone ? { timezone: timeZone } : {}),
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Webex meeting creation failed with status ${res.status}: ${await res.text()}`,
    );
  }

  return webexMeetingToConferencing(
    webexMeetingResponseSchema.parse(await res.json()),
  );
}

// Graph does not add the meeting to the organizer's Outlook calendar; the
// event's own invite carries it.
async function createTeamsMeeting({
  accessToken,
  title,
  start,
  end,
  signal,
}: MeetingRequest): Promise<Conferencing> {
  const res = await fetch(TEAMS_ONLINE_MEETINGS_URL, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      subject: title,
      startDateTime: start.toISOString(),
      endDateTime: end.toISOString(),
    }),
  });

  if (!res.ok) {
    // Read for the log only; the status decides which error this is.
    const body = await res.text().catch(() => "");
    if (isTeamsMeetingRefusal(res.status)) {
      throw new TeamsMeetingRefusedError({ status: res.status, body });
    }
    throw new Error(
      `Teams meeting creation failed with status ${res.status}: ${body}`,
    );
  }

  return teamsMeetingToConferencing(
    teamsMeetingResponseSchema.parse(await res.json()),
  );
}

const meetingRequests = {
  zoom: createZoomMeeting,
  teams: createTeamsMeeting,
  webex: createWebexMeeting,
};

// The check runs inside the OAuth callback, so a request Microsoft never
// answers must not hold the connection open.
const TEAMS_CHECK_CREATE_TIMEOUT_MS = 10_000;
const TEAMS_CHECK_DELETE_TIMEOUT_MS = 5_000;

const checkTeamsHost = Effect.fn("ConferencingMeetings.checkTeamsHost")(
  function* ({ accessToken }: { accessToken: string }) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };

    const created = yield* callProvider((signal) =>
      createTeamsCheckMeeting({ headers, signal }),
    );
    if (!created.ok) {
      return created;
    }

    // The account has proven it can host. Whether the test meeting could be
    // removed is a separate matter and never changes that answer.
    yield* deleteTeamsCheckMeeting({ meetingId: created.meetingId, headers });
    return { ok: true as const };
  },
  Effect.catchTag("ProviderRequestError", ({ cause }) =>
    Effect.sync((): TeamsHostCheckResult => {
      logger.warn({ err: cause }, "Teams connection check failed to run");
      return { ok: false, reason: "inconclusive" };
    }),
  ),
);

async function createTeamsCheckMeeting({
  headers,
  signal,
}: {
  headers: Record<string, string>;
  signal: AbortSignal;
}) {
  const start = new Date(Date.now() + 60 * 60_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const res = await fetch(TEAMS_ONLINE_MEETINGS_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      subject: "Rallly connection check",
      startDateTime: start.toISOString(),
      endDateTime: end.toISOString(),
    }),
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(TEAMS_CHECK_CREATE_TIMEOUT_MS),
    ]),
  });

  if (!res.ok) {
    // The status alone decides; the body is only read for the log, and a
    // read that fails must not turn a refusal into an inconclusive check.
    const refused = isTeamsMeetingRefusal(res.status);
    const body = await res.text().catch(() => undefined);
    logger.warn(
      { status: res.status, body, refused },
      "Teams connection check did not create a meeting",
    );
    return {
      ok: false as const,
      reason: refused ? ("refused" as const) : ("inconclusive" as const),
    };
  }

  const { id } = teamsMeetingProbeResponseSchema.parse(await res.json());
  return { ok: true as const, meetingId: id };
}

// Tried twice, since a failure here is usually transient. A meeting that
// stays behind is on no calendar and expires on Microsoft's side; its id is
// logged so it can be removed by hand.
const deleteTeamsCheckMeeting = ({
  meetingId,
  headers,
}: {
  meetingId: string;
  headers: Record<string, string>;
}) =>
  callProvider(async (signal) => {
    const res = await fetch(
      `${TEAMS_ONLINE_MEETINGS_URL}/${encodeURIComponent(meetingId)}`,
      {
        method: "DELETE",
        headers,
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(TEAMS_CHECK_DELETE_TIMEOUT_MS),
        ]),
      },
    );
    // Already gone is as good as deleted.
    if (!res.ok && res.status !== 404) {
      throw new Error(`Delete answered with status ${res.status}`);
    }
  }).pipe(
    Effect.retry({ times: 1 }),
    Effect.catchTag("ProviderRequestError", ({ cause }) =>
      Effect.sync(() =>
        logger.warn(
          { err: cause, meetingId },
          "Teams connection check meeting was left behind",
        ),
      ),
    ),
  );

async function createMeetSpace({
  auth,
  signal,
}: {
  auth: GoogleAuthClient;
  signal: AbortSignal;
}): Promise<Conferencing> {
  const meet = googleMeet({ version: "v2", auth });
  const { data } = await meet.spaces.create(
    { requestBody: {} },
    { timeout: 30_000, signal },
  );

  return meetSpaceToConferencing(meetSpaceResponseSchema.parse(data));
}
