import { absoluteUrl, shareUrl } from "@rallly/utils/absolute-url";
import { Effect, Layer } from "effect";
import type { Context } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  describeRoute,
  generateSpecs,
  loadVendor,
  resolver,
  validator,
} from "hono-openapi";
import { after } from "next/server";
import type * as z from "zod";
import {
  queueApiPollQuotaWarning,
  releaseApiPollSlot,
  reserveApiPollSlot,
} from "@/features/api-keys/quota/mutations";
import { startOfNextUtcMonth } from "@/features/api-keys/quota/utils";
import { CalendarEvents } from "@/features/calendars/entry/service";
import { getAvailableConferencingProviders } from "@/features/conferencing/constants";
import { getConnectedConferencingProviders } from "@/features/conferencing/data";
import type { PollConferencing } from "@/features/conferencing/schema";
import { ConferencingMeetings } from "@/features/conferencing/service";
import { moderatedLinkText } from "@/features/conferencing/utils";
import { EmailBudgetStore } from "@/features/email-budget/service";
import { moderateContent } from "@/features/moderation/mutations";
import { ContentClassifier } from "@/features/moderation/service";
import { MAX_POLL_OPTIONS } from "@/features/poll/constants";
import {
  getPollParticipant,
  getPollParticipants,
  getPollResults,
  getPollWithOptions,
  listPolls,
} from "@/features/poll/data";
import { getPollInvites } from "@/features/poll/invite/data";
import { sendPollInvite } from "@/features/poll/invite/mutations";
import { getPollInvitePath } from "@/features/poll/invite/utils";
import { createPoll, deletePoll, updatePoll } from "@/features/poll/mutations";
import { schedulePoll } from "@/features/poll/schedule/mutations";
import type { ResultsVisibility } from "@/features/poll/schema";
import {
  getResultsVisibility,
  resolveHideParticipants,
  resolveResultsVisibilityInput,
  toAvailabilitySpans,
  toResultsVisibilityColumns,
} from "@/features/poll/utils";
import { getSpaceMemberByEmail } from "@/features/space/member/data";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { SlotGeneratorInput } from "@/lib/datetime/slot-generator";
import {
  dedupeTimeSlots,
  generateTimeSlots,
  hasTzOffset,
  parseStartTime,
} from "@/lib/datetime/slot-generator";
import { runEffect } from "@/lib/effect/run";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { isMaintenanceModeEnabled } from "@/lib/maintenance";
import { flushPostHog, identifyGroup, track } from "@/lib/posthog";
import { apiError, validationHook } from "../../middleware/api-error";
import { spaceApiKeyAuth } from "../../middleware/api-key";
import { toOpenApiSchema } from "../../middleware/openapi";
import { pollQuota } from "../../middleware/poll-quota";
import {
  RATE_LIMIT_PER_DAY,
  RATE_LIMIT_PER_MINUTE,
  rateLimit,
} from "../../middleware/rate-limit";
import { wideEvent } from "../../middleware/wide-event";
import { contactRoutes } from "../contacts";
import { createPollRequestExamples } from "../examples";
import {
  addPollOptionsInputSchema,
  createPollInputSchema,
  createPollInviteInputSchema,
  createPollInviteSuccessResponseSchema,
  deletePollOptionSuccessResponseSchema,
  deletePollSuccessResponseSchema,
  errorResponseSchema,
  getPollInvitesSuccessResponseSchema,
  getPollParticipantSuccessResponseSchema,
  getPollParticipantsSuccessResponseSchema,
  getPollResultsSuccessResponseSchema,
  listPollsQuerySchema,
  listPollsSuccessResponseSchema,
  pollResponseSchema,
  schedulePollInputSchema,
  schedulePollSuccessResponseSchema,
  updatePollInputSchema,
} from "../schemas";
import type { Env } from "../shared";
import {
  rateLimitExceededResponse,
  retryAfterHeader,
  serviceUnavailableResponse,
  spaceNotProResponse,
  unauthorizedResponse,
} from "../shared";

// The public URL has no `/api` prefix (https://api.rallly.co/v1/...), which
// is also what a standalone API deployment would serve, so Hono mounts at
// `/v1`. See `handler` below for how the app host's `/api/v1` reaches it.
const app = new Hono<Env>().basePath("/v1");

// Process-wide: hono-openapi keys converters by schema vendor, and every zod
// schema reports "zod".
loadVendor("zod", { toOpenAPISchema: toOpenApiSchema });

type PollKind = "date" | "time";

// All-day options are stored as UTC midnight of the calendar date, so the
// date is the first ten characters of the ISO string.
function toOptionResponse(
  kind: PollKind,
  option: { id: string; startTime: Date; duration: number },
) {
  if (kind === "date") {
    return {
      id: option.id,
      date: option.startTime.toISOString().slice(0, 10),
    };
  }
  return {
    id: option.id,
    startTime: option.startTime.toISOString(),
    duration: option.duration,
  };
}

function toPollResponseBody(poll: {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  conferencing: PollConferencing | null;
  timeZone: string | null;
  displayTimeZone: string | null;
  floating: boolean;
  status: string;
  kind: PollKind;
  createdAt: Date;
  updatedAt: Date;
  requireParticipantEmail: boolean;
  hideParticipants: boolean;
  hideScores: boolean;
  resultsVisibility: ResultsVisibility;
  disableComments: boolean;
  allowTentativeVotes: boolean;
  participantCount: number;
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  } | null;
  options: { id: string; startTime: Date; duration: number }[];
}) {
  // The settings in force: code from before "never" can leave the stored
  // columns disagreeing with it.
  const resultsVisibility = getResultsVisibility(poll);

  return {
    data: {
      id: poll.id,
      title: poll.title,
      description: poll.description,
      location: poll.location,
      conferencing: poll.conferencing ?? null,
      timeZone: poll.timeZone,
      displayTimeZone: poll.displayTimeZone,
      floating: poll.floating,
      status: poll.status,
      kind: poll.kind,
      createdAt: poll.createdAt.toISOString(),
      updatedAt: poll.updatedAt.toISOString(),
      organizer: poll.user
        ? {
            id: poll.user.id,
            name: poll.user.name,
            email: poll.user.email,
            image: poll.user.image,
          }
        : null,
      requireEmail: poll.requireParticipantEmail,
      hideParticipants: resolveHideParticipants({
        resultsVisibility,
        hideParticipants: poll.hideParticipants,
      }),
      ...toResultsVisibilityColumns(resultsVisibility),
      disableComments: poll.disableComments,
      allowTentativeVotes: poll.allowTentativeVotes,
      participantCount: poll.participantCount,
      options: poll.options.map((option) =>
        toOptionResponse(poll.kind, option),
      ),
      adminUrl: absoluteUrl(`/polls/${poll.id}`),
      inviteUrl: shareUrl(`/invite/${poll.id}`),
    },
  };
}

app.use("*", wideEvent({ service: "api-v1" }));

// Every response except the public spec is scoped to an API key, so nothing
// in between may store it.
for (const path of ["/polls", "/polls/*", "/contacts", "/contacts/*"]) {
  app.use(path, async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });
}

app.use("*", async (c, next) => {
  if (isMaintenanceModeEnabled()) {
    return c.json(
      apiError("SERVICE_UNAVAILABLE", "The app is down for maintenance"),
      503,
      { "Retry-After": "300" },
    );
  }
  await next();
});

app.notFound((c) =>
  c.json(
    apiError("NOT_FOUND", `No route matches ${c.req.method} ${c.req.path}.`),
    404,
  ),
);

// The wide event middleware reads `c.error`, which hono sets before calling
// this handler, so the original error is logged there. The client only ever
// sees a generic message.
app.onError((error, c) => {
  if (error instanceof HTTPException) {
    // Bearer auth throws with a prebuilt JSON response.
    if (error.res) {
      return error.getResponse();
    }
    // hono's validator throws a bare 400 for a body it cannot parse.
    if (error.status === 400) {
      return c.json(apiError("VALIDATION_ERROR", error.message), 400);
    }
  }
  return c.json(
    apiError("INTERNAL_ERROR", "Something went wrong. Try again later."),
    500,
  );
});

// Each instance serves its own spec, so the quota is described only where it
// is enforced.
const isPollQuotaEnabled = isFeatureEnabled("apiPollQuota");

const pollQuotaHeaders = {
  "X-Poll-Quota-Limit": {
    description: "Polls the space may create through the API this month.",
    schema: { type: "integer" as const },
  },
  "X-Poll-Quota-Used": {
    description:
      "Polls the space has created through the API this month. Can exceed the limit if the limit was lowered.",
    schema: { type: "integer" as const },
  },
  "X-Poll-Quota-Reset": {
    description:
      "When the monthly count resets: the start of the next calendar month, as an ISO 8601 instant in UTC.",
    schema: { type: "string" as const, format: "date-time" },
  },
};

const createPollTooManyRequestsResponse = {
  description:
    "Rate limit exceeded (`RATE_LIMIT_EXCEEDED`), or the space has used its monthly API poll quota (`POLL_QUOTA_EXCEEDED`). Both include a `Retry-After` header; for the quota it is the number of seconds until the quota resets.",
  headers: { ...retryAfterHeader, ...pollQuotaHeaders },
  content: {
    "application/json": {
      schema: resolver(errorResponseSchema),
    },
  },
};

async function buildOpenApiSpec() {
  const spec = await generateSpecs(app, {
    documentation: {
      info: {
        title: "Rallly API",
        version: "1.0.0",
        description: [
          "## Versioning",
          "",
          "`v1` is stable. Additive changes (new endpoints, new optional fields) may land on this path at any time; breaking changes only arrive under a new version prefix.",
          "",
          "## Rate limits",
          "",
          `All endpoints share two limits per space: **${RATE_LIMIT_PER_MINUTE} requests per minute** and **${RATE_LIMIT_PER_DAY} requests per day**. Both are fixed windows that open with the first request and reset when they expire. Both limits are per space, not per API key, so creating additional keys does not increase throughput.`,
          "",
          "Every response from an authenticated request includes the standard `RateLimit-*` headers. Responses sent before the limiter runs (`401`, `403`, and the maintenance `503`) do not. `RateLimit-Policy` lists both limits; `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` describe whichever limit is closest to being exhausted. When either limit is exceeded the API responds with `429 Too Many Requests`, a `RATE_LIMIT_EXCEEDED` error body, and a `Retry-After` header indicating how many seconds to wait before retrying.",
          "",
          "If the rate limit store cannot be reached the API fails closed and responds with `503 Service Unavailable`, a `SERVICE_UNAVAILABLE` error body, and a `Retry-After` header.",
          "",
          ...(isPollQuotaEnabled
            ? [
                "## Poll quota",
                "",
                "Polls created through the API count against a monthly quota per space, which resets at the start of each calendar month in UTC. Every `POST /polls` response that passes authentication and the rate limit includes `X-Poll-Quota-Limit`, `X-Poll-Quota-Used` and `X-Poll-Quota-Reset` (an ISO 8601 instant in UTC). Requests that fail validation are not counted, and deleting a poll does not give its slot back. When the quota is used up, `POST /polls` responds with `429 Too Many Requests`, a `POLL_QUOTA_EXCEEDED` error body, and a `Retry-After` header with the seconds until the reset. The space owner can raise the quota from the API keys settings page.",
                "",
              ]
            : []),
          "## Dates and times",
          "",
          "Every poll has a `kind`. A `date` poll offers calendar days: each option carries a `date` in `YYYY-MM-DD` format, which is a floating date with no time component and no timezone, so never convert it through a timezone. A `time` poll offers time slots: each option carries a `startTime` as an ISO 8601 instant in UTC and a `duration` in minutes; convert `startTime` into the poll's `displayTimeZone` for display, or into the viewer's own zone when `displayTimeZone` is `null`. A legacy poll with `floating: true` has times with no zone: read each `startTime`'s clock time as written, without converting it. Timestamps such as `createdAt` and `updatedAt` are always ISO 8601 instants in UTC.",
          "",
          "## Request bodies",
          "",
          "Request bodies are validated strictly: a field that is not part of the documented schema is rejected with `VALIDATION_ERROR` rather than ignored, so a misspelt setting never silently falls back to its default.",
          "",
          "## Enums",
          "",
          "Vote types are an open set. The built-in values are `yes`, `ifNeedBe` and `no`; new types may be added without a version change, so clients must tolerate values they do not recognise. `status` and `kind` are closed sets.",
          "",
          "## Lists",
          "",
          "List endpoints return the items in `data`. `GET /polls` and `GET /contacts` are paginated: they return a `nextCursor` beside `data`; pass it as the `cursor` query parameter to fetch the next page, and it is `null` on the last page. `GET /polls/:pollId/participants` and `GET /polls/:pollId/invites` return every item in one response.",
          "",
          "## Errors",
          "",
          'Every failure is `application/json` with the shape `{ "error": { "code", "message" } }`. `code` is stable and safe to branch on; `message` is human-readable and may change. `VALIDATION_ERROR` messages name each offending field.',
          "",
          "| Status | Code | When |",
          "| --- | --- | --- |",
          "| 400 | `VALIDATION_ERROR` | The body or query string did not match the schema, contained an unknown field, or the body was not valid JSON |",
          "| 400 | `INVALID_AUTHORIZATION_HEADER` | The `Authorization` header is not `Bearer <key>` |",
          "| 400 | `ORGANIZER_NOT_MEMBER` | The organizer email is not a member of the space |",
          "| 400 | `TOO_MANY_OPTIONS` | More than the maximum number of poll options |",
          "| 400 | `CONFERENCING_UNAVAILABLE` | The requested video call provider is not offered on this instance |\n| 400 | `CONFERENCING_NOT_CONNECTED` | The organizer has not connected an account for the requested video call provider |\n| 400 | `INAPPROPRIATE_CONTENT` | The title, description, location or video call was flagged by content moderation |",
          "| 400 | `CONFERENCING_MISSING_PERMISSION` | The organizer's video call account is connected without permission to create meetings, so they need to reconnect it |",
          "| 400 | `CONFERENCING_CANNOT_HOST` | The organizer's video call account cannot host meetings |",
          "| 400 | `OPTION_NOT_FOUND` | The option is not one of the poll's options |",
          "| 400 | `UNKNOWN_PARTICIPANT` | A participant id in `notifyParticipantIds` is not a participant of the poll |",
          "| 401 | `UNAUTHORIZED` | The API key is missing, invalid, expired or revoked, or its owner is banned |",
          "| 403 | `SPACE_NOT_PRO` | The space behind the key has no Pro subscription |",
          "| 404 | `NOT_FOUND` | No route matches the method and path |",
          "| 404 | `POLL_NOT_FOUND` | The poll does not exist or belongs to another space |",
          "| 404 | `OPTION_NOT_FOUND` | The option to remove is not one of the poll's options |",
          "| 404 | `PARTICIPANT_NOT_FOUND` | The participant does not exist or belongs to another poll |",
          "| 404 | `CONTACT_NOT_FOUND` | The contact does not exist, belongs to another space, or belongs to another member while collaboration is off |",
          "| 409 | `POLL_NOT_OPEN` | The poll is closed, scheduled or canceled, so it takes no new invites |",
          "| 409 | `ALREADY_INVITED` | The address already has a pending invite to the poll |",
          "| 409 | `ALREADY_RESPONDED` | Someone with the address has already responded to the poll |",
          "| 409 | `POLL_ALREADY_SCHEDULED` | The poll has already been scheduled |",
          "| 409 | `POLL_UNASSIGNED` | Nobody is assigned to the poll, so it cannot be scheduled until an admin assigns it to a member |",
          "| 409 | `NO_OPTIONS_LEFT` | The option is the poll's only one, so it cannot be removed |",
          '| 409 | `TENTATIVE_VOTES_IN_USE` | `allowTentativeVotes` cannot be turned off, because a participant has answered "if need be" |',
          "| 409 | `CONTACT_EMAIL_TAKEN` | Another contact already has the address |",
          "| 429 | `RATE_LIMIT_EXCEEDED` | A rate limit window is exhausted |",
          "| 429 | `INVITE_LIMIT_EXCEEDED` | The space owner has sent the most invites allowed in 24 hours |",
          ...(isPollQuotaEnabled
            ? [
                "| 429 | `POLL_QUOTA_EXCEEDED` | The space has used its monthly API poll quota |",
              ]
            : []),
          "| 502 | `INVITE_EMAIL_FAILED` | The invite email could not be confirmed as sent; the invite was removed, so the request can be retried |",
          "| 502 | `INVITE_EMAIL_FAILED_INVITE_KEPT` | The invite email could not be confirmed as sent and the invite could not be removed; it stays pending until removed in the app |",
          "| 502 | `CONFERENCING_FAILED` | The video call provider could not create the meeting; the poll was not scheduled |",
          "| 503 | `SERVICE_UNAVAILABLE` | Maintenance, or the rate limit store cannot be reached |",
          "| 500 | `INTERNAL_ERROR` | Unexpected failure; the request id is logged |",
        ].join("\n"),
      },
      // The public host serves `/v1/...` directly; without one the API is
      // reachable under the app's `/api` prefix. Read from process.env like
      // lib/maintenance.ts: `@/env` validates eagerly on import.
      servers: [{ url: process.env.API_BASE_URL ?? absoluteUrl("/api") }],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
          },
        },
      },
    },
  });

  // hono-openapi's validator middleware owns the request body schema and
  // overwrites any content set via describeRoute, so named examples have to
  // be attached to the generated spec instead.
  // The validator emits request bodies without `required`, which OpenAPI
  // reads as optional, though every POST and PATCH rejects a missing body.
  for (const path of Object.values(spec.paths)) {
    for (const operation of [path?.post, path?.patch]) {
      const requestBody = operation?.requestBody;
      if (requestBody && "content" in requestBody) {
        requestBody.required = true;
      }
    }
  }

  const createPollRequestBody = spec.paths["/v1/polls"]?.post?.requestBody;
  if (createPollRequestBody && "content" in createPollRequestBody) {
    const media = createPollRequestBody.content?.["application/json"];
    if (media) {
      media.examples = createPollRequestExamples;
    }
  }

  return spec;
}

let openApiSpec: Awaited<ReturnType<typeof buildOpenApiSpec>> | undefined;

app.get("/openapi", async (c) => {
  openApiSpec ??= await buildOpenApiSpec();
  return c.json(openApiSpec);
});

// Same gates as the app: the instance must offer the provider and the
// organizer must have linked an account, since their account hosts the
// meeting at finalize. A custom call needs neither.
async function checkConferencing({
  conferencing,
  organizerUserId,
}: {
  conferencing: PollConferencing | null | undefined;
  organizerUserId: string | undefined;
}) {
  if (!conferencing || conferencing.provider === "custom") {
    return null;
  }
  if (!getAvailableConferencingProviders().includes(conferencing.provider)) {
    return apiError(
      "CONFERENCING_UNAVAILABLE",
      `${conferencing.provider} is not available on this instance.`,
    );
  }
  const connected = organizerUserId
    ? await getConnectedConferencingProviders(organizerUserId)
    : [];
  if (!connected.includes(conferencing.provider)) {
    return apiError(
      "CONFERENCING_NOT_CONNECTED",
      `The organizer has not connected a ${conferencing.provider} account.`,
    );
  }
  return null;
}

// Same gate as the app. The strike goes to the key holder, who is the
// paying account, whichever member the poll is organized by.
async function checkContent({
  spaceOwnerId,
  content: { title, description, location, conferencing },
}: {
  spaceOwnerId: string;
  content: {
    title?: string;
    description?: string | null;
    location?: string | null;
    conferencing?: PollConferencing | null;
  };
}) {
  const moderation = await runEffect(
    moderateContent({
      userId: spaceOwnerId,
      content: {
        Title: title ?? "",
        Description: description ?? "",
        Location: location ?? "",
        Conferencing:
          conferencing?.provider === "custom"
            ? `${conferencing.label} ${moderatedLinkText(conferencing.uri)}`
            : "",
      },
    }).pipe(Effect.provide(ContentClassifier.layer)),
  );

  return moderation.verdict === "flagged"
    ? apiError(
        "INAPPROPRIATE_CONTENT",
        "This content was flagged by moderation and cannot be published.",
      )
    : null;
}

app.post(
  "/polls",
  spaceApiKeyAuth,
  rateLimit,
  pollQuota,
  describeRoute({
    tags: ["Polls"],
    summary: "Create a poll",
    description: [
      "Creates a poll and responds with `201 Created` and the full poll, exactly as `GET /polls/:pollId` returns it. Share `inviteUrl` with participants. The request mirrors the response: `kind` chooses what participants vote on, and `options` takes the same shape the poll returns, so a poll can be recreated from the body of a `GET`. A poll has at most 100 options.",
      "",
      "## Date poll",
      "",
      'Pass `kind: "date"` and `options`, one `{ "date": "YYYY-MM-DD" }` per day. Each becomes one all-day option. Dates are floating calendar days with no timezone, so never convert them through one. Duplicate dates are removed.',
      "",
      "```json",
      "{",
      '  "title": "Team offsite",',
      '  "kind": "date",',
      '  "options": [{ "date": "2027-03-01" }, { "date": "2027-03-02" }, { "date": "2027-03-03" }]',
      "}",
      "```",
      "",
      "## Time poll",
      "",
      'Pass `kind: "time"`, a `timeZone` (the IANA zone the times are written in), a default `duration` in minutes, and the slots as `options`, `generators` or both. `timeZone` may only be left out when every `startTime` carries an offset and there are no `generators`.',
      "",
      "Participants see the times in their own time zone. To show everyone the times in one zone instead, pass `displayTimeZone` with an IANA zone.",
      "",
      "### Explicit slots",
      "",
      "Each entry in `options` is one slot: a `startTime` and an optional `duration` that overrides the poll default. A `startTime` with no offset, like `2027-03-01T09:00:00`, is wall clock time in `timeZone`; one with an offset or `Z` is an absolute instant. A `startTime` with no offset sent without a `timeZone` is rejected with `VALIDATION_ERROR`.",
      "",
      "```json",
      "{",
      '  "title": "Kickoff",',
      '  "kind": "time",',
      '  "timeZone": "Europe/London",',
      '  "duration": 60,',
      '  "options": [',
      '    { "startTime": "2027-03-01T09:00:00" },',
      '    { "startTime": "2027-03-02T14:00:00", "duration": 90 }',
      "  ]",
      "}",
      "```",
      "",
      "### Slot generators",
      "",
      "Each object in `generators` expands into recurring slots of `duration` minutes from a schedule, so availability across days or weeks does not have to be listed slot by slot. `duration` and `timeZone` are required when `generators` is set.",
      "",
      "```json",
      "{",
      '  "title": "Interview availability",',
      '  "kind": "time",',
      '  "timeZone": "America/New_York",',
      '  "duration": 30,',
      '  "generators": [',
      "    {",
      '      "startDate": "2027-03-01",',
      '      "endDate": "2027-03-05",',
      '      "days": ["mon", "tue", "wed", "thu", "fri"],',
      '      "from": "09:00",',
      '      "to": "12:00",',
      '      "interval": 60',
      "    }",
      "  ]",
      "}",
      "```",
      "",
      "This produces 30 minute slots at 09:00, 10:00 and 11:00 New York time on each weekday from 1 to 5 March, fifteen options in all. Drop `interval` and the window fills with back to back slots at 09:00, 09:30, 10:00, 10:30, 11:00 and 11:30.",
      "",
      "| Field | Meaning |",
      "| --- | --- |",
      "| `startDate`, `endDate` | The date range, inclusive. Fewer than 366 days. |",
      "| `days` | Days of the week to include: `mon` to `sun`. Optional; defaults to every day. |",
      "| `from` | Earliest slot start on each day, `HH:mm` in `timeZone`. |",
      "| `to` | End of the daily window, `HH:mm` in `timeZone`. A slot is only generated if it ends by this time. Must be later than `from`. |",
      "| `interval` | Minutes between slot starts. Optional; defaults to `duration`, which gives back to back slots. |",
      "",
      "A generator that cannot produce a slot is rejected with `VALIDATION_ERROR` naming the field: `to` not later than `from`, a window shorter than `duration`, or a range that contains none of the listed days. Generators are expanded when the poll is created, the result is appended to `options`, and duplicate slots are removed. A request that would exceed 100 options fails with `TOO_MANY_OPTIONS`.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      201: {
        description: "Poll created",
        ...(isPollQuotaEnabled ? { headers: pollQuotaHeaders } : {}),
        content: {
          "application/json": {
            schema: resolver(pollResponseSchema),
          },
        },
      },
      400: {
        description: "Invalid input",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: isPollQuotaEnabled
        ? createPollTooManyRequestsResponse
        : rateLimitExceededResponse,
      503: serviceUnavailableResponse,
    },
  }),
  validator("json", createPollInputSchema, validationHook),
  async (c) => {
    const input = c.req.valid("json");
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const organizerNotMember = () =>
      c.json(
        apiError(
          "ORGANIZER_NOT_MEMBER",
          "The specified organizer is not a member of this space.",
        ),
        400,
      );

    // Determine the organizer userId
    let organizerUserId = spaceOwnerId;

    if (input.organizer) {
      const spaceMember = await getSpaceMemberByEmail({
        spaceId,
        email: input.organizer.email,
      });

      if (!spaceMember) {
        return organizerNotMember();
      }

      organizerUserId = spaceMember.userId;
    }

    const { conferencing } = input;
    const refusal =
      (await checkConferencing({ conferencing, organizerUserId })) ??
      (await checkContent({ spaceOwnerId, content: input }));
    if (refusal) {
      return c.json(refusal, 400);
    }

    const trackPollCreated = (
      poll: Effect.Success<ReturnType<typeof createPoll>>,
    ) => {
      const kind = poll.options.some((o) => o.duration > 0) ? "time" : "date";

      identifyGroup({
        groupType: "poll",
        groupKey: poll.id,
        properties: {
          name: poll.title,
          status: poll.status,
          kind,
          created_at: poll.createdAt,
          comment_count: 0,
          option_count: poll.options.length,
          has_location: !!poll.location,
          has_description: !!poll.description,
          timeZone: poll.timeZone,
          muted: false,
        },
      });

      track(
        { id: organizerUserId, isGuest: false },
        {
          event: "poll_create",
          properties: {
            title: poll.title,
            kind,
            source: "api",
            apiVersion: "v1",
            pollId: poll.id,
            optionCount: poll.options.length,
            hasLocation: !!poll.location,
            hasConferencing: !!poll.conferencing,
            conferencingProvider: poll.conferencing?.provider ?? null,
            hasDescription: !!poll.description,
            timeZone: poll.timeZone,
            requireParticipantEmail: input.requireEmail,
            hideParticipants: poll.hideParticipants,
            hideScores: poll.hideScores,
            resultsVisibility: getResultsVisibility(poll),
            disableComments: poll.disableComments,
            allowTentativeVotes: poll.allowTentativeVotes,
            isGuest: false,
          },
          groups: {
            poll: poll.id,
            space: spaceId,
          },
        },
      );

      after(() => flushPostHog());
    };

    // Every API poll is counted, whether or not the quota is enforced, so
    // usage is known before enforcement starts. The quota middleware only
    // sets a limit while the capability is on; without one the reservation
    // counts and never refuses.
    const createPollWithUsage = async (
      params: Parameters<typeof createPoll>[0],
    ) => {
      const now = new Date();
      const limit = c.get("pollQuota")?.limit ?? null;
      const slot = await runEffect(reserveApiPollSlot({ spaceId, now, limit }));
      if (!slot.reserved) {
        return {
          ok: false as const,
          reason: "quota" as const,
          limit,
          resetAt: startOfNextUtcMonth(now),
          now,
        };
      }

      const releaseSlot = () =>
        runEffect(
          releaseApiPollSlot({ spaceId, period: slot.period }).pipe(
            Effect.ignore,
          ),
        );

      let poll: Effect.Success<ReturnType<typeof createPoll>> | null;
      try {
        poll = await runEffect(
          createPoll(params).pipe(
            // API keys belong to Pro spaces, which have no open poll limit,
            // so this is never expected; it fails the request as before.
            Effect.catchTags({
              OpenPollLimitReachedError: (error) => Effect.die(error),
              // The organizer left the space since the check above.
              NotSpaceMemberError: () => Effect.succeed(null),
            }),
          ),
        );
      } catch (error) {
        await releaseSlot();
        throw error;
      }

      if (!poll) {
        await releaseSlot();
        return { ok: false as const, reason: "organizer" as const };
      }

      if (limit !== null) {
        const { count } = slot;
        c.header("X-Poll-Quota-Used", count.toString());
        // The reservation's month, which can be a month later than the one
        // the middleware read if the request crossed a UTC month boundary.
        c.header("X-Poll-Quota-Reset", startOfNextUtcMonth(now).toISOString());
        after(() =>
          runEffect(queueApiPollQuotaWarning({ spaceId, limit, count, now })),
        );
      }

      return { ok: true as const, poll };
    };

    const pollQuotaExceeded = ({
      limit,
      resetAt,
      now,
    }: {
      limit: number | null;
      resetAt: Date;
      now: Date;
    }) => {
      track(
        { id: spaceOwnerId, isGuest: false },
        {
          event: "api_poll_quota:limit_reach",
          properties: { limit },
          groups: { space: spaceId },
        },
      );
      after(() => flushPostHog());

      const retryAfter = Math.max(
        0,
        Math.ceil((resetAt.getTime() - now.getTime()) / 1000),
      );
      return c.json(
        apiError(
          "POLL_QUOTA_EXCEEDED",
          `This space has reached its monthly API poll quota. It resets at ${resetAt.toISOString()}. To raise it, add API capacity at ${absoluteUrl("/settings/api-keys")}.`,
        ),
        429,
        {
          "Retry-After": retryAfter.toString(),
          "X-Poll-Quota-Reset": resetAt.toISOString(),
        },
      );
    };

    if (input.kind === "date") {
      const dates = [...new Set(input.options.map((option) => option.date))];
      if (dates.length > MAX_POLL_OPTIONS) {
        return c.json(
          apiError(
            "TOO_MANY_OPTIONS",
            `Too many options (${dates.length}). Maximum allowed is ${MAX_POLL_OPTIONS}.`,
          ),
          400,
        );
      }

      const options = dates.map((date) => ({
        startTime: new Date(`${date}T00:00:00.000Z`),
        duration: 0,
      }));

      const created = await createPollWithUsage({
        userId: organizerUserId,
        title: input.title,
        description: input.description,
        location: input.location,
        conferencing,
        requireParticipantEmail: input.requireEmail,
        hideParticipants: input.hideParticipants,
        resultsVisibility: resolveResultsVisibilityInput(input),
        disableComments: input.disableComments,
        allowTentativeVotes: input.allowTentativeVotes,
        options,
        spaceId,
      });

      if (!created.ok) {
        return created.reason === "quota"
          ? pollQuotaExceeded(created)
          : organizerNotMember();
      }
      const { poll } = created;

      trackPollCreated(poll);

      return c.json(pollResponseSchema.parse(toPollResponseBody(poll)), 201);
    }

    const { timeZone } = input;
    // The schema guarantees a duration wherever it is read: every option
    // without its own carries the poll default, and generators require it.
    const defaultDuration = input.duration ?? 0;

    const timeSlots = [
      ...(input.options ?? []).map((option) =>
        parseStartTime(
          option.startTime,
          timeZone,
          option.duration ?? defaultDuration,
        ),
      ),
      ...(input.generators ?? []).flatMap((generator) => {
        const slotGenerator: SlotGeneratorInput = {
          startDate: generator.startDate,
          endDate: generator.endDate,
          daysOfWeek: generator.days,
          fromTime: generator.from,
          toTime: generator.to,
          interval: generator.interval,
        };
        return generateTimeSlots(slotGenerator, timeZone, defaultDuration);
      }),
    ];

    const options = dedupeTimeSlots(timeSlots);

    // Unreachable for inputs the schema accepts; guards the poll against an
    // expansion edge case (a window that vanishes on a DST change) rather
    // than creating it empty.
    if (!options.length) {
      return c.json(
        apiError(
          "VALIDATION_ERROR",
          "generators: no slot fits the daily window on any listed day.",
        ),
        400,
      );
    }

    if (options.length > MAX_POLL_OPTIONS) {
      return c.json(
        apiError(
          "TOO_MANY_OPTIONS",
          `Too many options generated (${options.length}). Maximum allowed is ${MAX_POLL_OPTIONS}.`,
        ),
        400,
      );
    }

    const created = await createPollWithUsage({
      userId: organizerUserId,
      title: input.title,
      description: input.description,
      location: input.location,
      conferencing,
      timeZone,
      displayTimeZone: input.displayTimeZone ?? null,
      requireParticipantEmail: input.requireEmail,
      hideParticipants: input.hideParticipants,
      resultsVisibility: resolveResultsVisibilityInput(input),
      disableComments: input.disableComments,
      allowTentativeVotes: input.allowTentativeVotes,
      options,
      spaceId,
    });

    if (!created.ok) {
      return created.reason === "quota"
        ? pollQuotaExceeded(created)
        : organizerNotMember();
    }
    const { poll } = created;

    trackPollCreated(poll);

    return c.json(pollResponseSchema.parse(toPollResponseBody(poll)), 201);
  },
);

app.get(
  "/polls",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "List polls",
    description: [
      "Lists the polls in the space associated with the API key, sorted by creation date (newest first).",
      "",
      "Use the `status` query parameter to only return polls in a given state — for example `status=open` to sweep polls that are still collecting responses. Results are paginated with a cursor: pass the `nextCursor` value from the previous response to fetch the next page.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(listPollsSuccessResponseSchema),
          },
        },
      },
      400: {
        description: "Invalid query parameters",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
    },
  }),
  validator("query", listPollsQuerySchema, validationHook),
  async (c) => {
    const { status, cursor, limit } = c.req.valid("query");
    const { spaceId } = c.get("apiAuth");

    const { polls, nextCursor } = await listPolls({
      spaceId,
      status,
      cursor,
      limit,
    });

    return c.json(
      listPollsSuccessResponseSchema.parse({
        data: polls.map((poll) => toPollResponseBody(poll).data),
        nextCursor,
      }),
    );
  },
);

app.get(
  "/polls/:pollId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Get a poll",
    description:
      "Retrieves a poll by ID with its options, settings, organizer and `participantCount`. The poll must belong to the space associated with the API key. Compare `updatedAt` between reads to notice changes.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(pollResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const poll = await getPollWithOptions({ pollId, spaceId });

    if (!poll) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    return c.json(pollResponseSchema.parse(toPollResponseBody(poll)));
  },
);

const updatePollErrors = {
  notFound: {
    status: 404,
    code: "POLL_NOT_FOUND",
    message: "Poll not found or does not belong to this space.",
  },
  optionNotFound: {
    status: 404,
    code: "OPTION_NOT_FOUND",
    message: "The option is not one of the poll's options.",
  },
  invalidOptions: {
    status: 400,
    code: "VALIDATION_ERROR",
    message: "options: The options do not fit the poll.",
  },
  displayTimeZoneNotSupported: {
    status: 400,
    code: "VALIDATION_ERROR",
    message: "displayTimeZone: Only a time poll with a time zone can have one.",
  },
  tooManyOptions: {
    status: 400,
    code: "TOO_MANY_OPTIONS",
    message: `Too many options. A poll can have at most ${MAX_POLL_OPTIONS}.`,
  },
  NO_OPTIONS: {
    status: 409,
    code: "NO_OPTIONS_LEFT",
    message:
      "A poll needs at least one option of its `kind`. Add another option before you remove this one.",
  },
  POLL_SCHEDULED: {
    status: 409,
    code: "POLL_ALREADY_SCHEDULED",
    message: "The poll has been scheduled, so it can no longer be changed.",
  },
  TENTATIVE_VOTES_IN_USE: {
    status: 409,
    code: "TENTATIVE_VOTES_IN_USE",
    message:
      'allowTentativeVotes cannot be turned off, because a participant has answered "if need be".',
  },
} as const;

/**
 * The options to add as instants, or the reason they don't fit the poll.
 * Times without an offset are read in the zone the poll's times were entered
 * in; a floating poll has none and stores its wall clock times as UTC.
 */
function parseAddedOptions(
  poll: { kind: PollKind; timeZone: string | null; floating: boolean },
  options: z.output<typeof addPollOptionsInputSchema>["options"],
) {
  const parsed: { startTime: Date; duration: number }[] = [];
  for (const [index, option] of options.entries()) {
    if ("date" in option) {
      if (poll.kind !== "date") {
        return {
          ok: false as const,
          message: `options.${index}: This is a time poll. Send \`startTime\` and \`duration\`.`,
        };
      }
      parsed.push({
        startTime: new Date(`${option.date}T00:00:00.000Z`),
        duration: 0,
      });
      continue;
    }
    if (poll.kind !== "time") {
      return {
        ok: false as const,
        message: `options.${index}: This is a date poll. Send \`date\`.`,
      };
    }
    if (poll.floating && hasTzOffset(option.startTime)) {
      return {
        ok: false as const,
        message: `options.${index}.startTime: The poll's times have no time zone. Send the time without an offset.`,
      };
    }
    parsed.push(
      parseStartTime(
        option.startTime,
        poll.timeZone ?? undefined,
        option.duration,
      ),
    );
  }
  return { ok: true as const, options: parsed };
}

type PollEditRefusal = keyof typeof updatePollErrors;

function refusePollEdit(
  c: Context<Env>,
  reason: PollEditRefusal,
  detail?: string,
) {
  const { code, message, status } = updatePollErrors[reason];
  return c.json(apiError(code, detail ?? message), status);
}

/** Saves an edit to a poll of the key's space and reads the poll back. */
async function editPoll({
  spaceId,
  input,
  readOptionsToAdd,
}: {
  spaceId: AuthorizedSpaceId;
  input: Parameters<typeof updatePoll>[0]["input"];
  readOptionsToAdd?: NonNullable<
    Parameters<typeof updatePoll>[0]["space"]
  >["readOptionsToAdd"];
}) {
  const refused = (reason: PollEditRefusal, detail?: string) => ({
    ok: false as const,
    reason,
    detail,
  });

  const result = await runEffect(
    updatePoll({
      // API keys are space credentials, not a person, so the actor is unknown.
      userId: null,
      input,
      space: { id: spaceId, readOptionsToAdd },
    }).pipe(
      Effect.map((saved) => {
        if (!saved) {
          return "notFound" as const;
        }
        return saved.ok ? ("updated" as const) : saved.error.code;
      }),
      Effect.catchTags({
        PollOptionNotFoundError: () =>
          Effect.succeed("optionNotFound" as const),
        DisplayTimeZoneNotSupportedError: () =>
          Effect.succeed("displayTimeZoneNotSupported" as const),
        InvalidPollOptionsError: ({ message }) => Effect.succeed({ message }),
        TooManyPollOptionsError: () =>
          Effect.succeed("tooManyOptions" as const),
      }),
    ),
  );

  if (
    result === "TIME_ZONE_REQUIRED" ||
    result === "TIME_ZONE_LOCKED_BY_VOTES"
  ) {
    // Only an edit of the entry zone is refused with these.
    throw new Error(`Unexpected poll update refusal: ${result}`);
  }
  if (typeof result === "object") {
    return refused("invalidOptions", result.message);
  }
  if (result !== "updated") {
    return refused(result);
  }

  const poll = await getPollWithOptions({ pollId: input.pollId, spaceId });
  if (!poll) {
    // Someone deleted it since.
    return refused("notFound");
  }

  identifyGroup({
    groupType: "poll",
    groupKey: poll.id,
    properties: {
      name: poll.title,
      status: poll.status,
      option_count: poll.options.length,
      has_location: !!poll.location,
      has_description: !!poll.description,
    },
  });

  return { ok: true as const, poll };
}

app.patch(
  "/polls/:pollId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Update a poll",
    description: [
      "Changes a poll's details and settings and responds with the whole poll, exactly as `GET /polls/:pollId` returns it. The poll must belong to the space associated with the API key. A field you leave out keeps its value; `null` clears `description`, `location`, `conferencing` or `displayTimeZone`. The request applies as a whole or not at all.",
      "",
      "A poll can be changed until it is scheduled; after that the request fails with `POLL_ALREADY_SCHEDULED`. A poll's `kind`, `timeZone` and `organizer` cannot be changed. To change its options, use `POST /polls/:pollId/options` and `DELETE /polls/:pollId/options/:optionId`.",
      "",
      "Participants are not notified. A change sends the `poll.updated` webhook.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Poll updated",
        content: {
          "application/json": {
            schema: resolver(pollResponseSchema),
          },
        },
      },
      400: {
        description:
          "Invalid request body (`VALIDATION_ERROR`), a video call provider that is not available or not connected (`CONFERENCING_UNAVAILABLE`, `CONFERENCING_NOT_CONNECTED`), or content flagged by moderation (`INAPPROPRIATE_CONTENT`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      409: {
        description:
          'The poll has been scheduled (`POLL_ALREADY_SCHEDULED`), or tentative votes cannot be turned off because a participant has answered "if need be" (`TENTATIVE_VOTES_IN_USE`)',
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
    },
  }),
  validator("json", updatePollInputSchema, validationHook),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");
    const input = c.req.valid("json");

    const current = await getPollWithOptions({ pollId, spaceId });
    if (!current) {
      return refusePollEdit(c, "notFound");
    }
    if (current.status === "scheduled") {
      return refusePollEdit(c, "POLL_SCHEDULED");
    }

    const { conferencing } = input;
    const refusal =
      // An unchanged provider still saves after the organizer disconnects it.
      (conferencing?.provider === current.conferencing?.provider
        ? null
        : await checkConferencing({
            conferencing,
            organizerUserId: current.user?.id,
          })) ?? (await checkContent({ spaceOwnerId, content: input }));
    if (refusal) {
      return c.json(refusal, 400);
    }

    const result = await editPoll({
      spaceId,
      input: {
        pollId,
        title: input.title,
        description: input.description,
        location: input.location,
        conferencing,
        displayTimeZone: input.displayTimeZone,
        requireParticipantEmail: input.requireEmail,
        hideParticipants: input.hideParticipants,
        resultsVisibility: input.resultsVisibility,
        disableComments: input.disableComments,
        allowTentativeVotes: input.allowTentativeVotes,
      },
    });
    if (!result.ok) {
      return refusePollEdit(c, result.reason);
    }

    track(
      { id: spaceOwnerId, isGuest: false },
      {
        event: "api:poll_update",
        properties: { fields: Object.keys(input) },
        groups: { poll: pollId, space: spaceId },
      },
    );
    after(() => flushPostHog());

    return c.json(pollResponseSchema.parse(toPollResponseBody(result.poll)));
  },
);

app.post(
  "/polls/:pollId/options",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Add options to a poll",
    description: [
      "Adds one or more options to a poll and responds with `201 Created` and the whole poll, exactly as `GET /polls/:pollId` returns it. The poll must belong to the space associated with the API key. Either every option is added or none.",
      "",
      "The options a poll already has keep their ids and votes, and an option it already has is skipped. A poll has at most 100 options; a request that would exceed that fails with `TOO_MANY_OPTIONS`. Options can be added until the poll is scheduled.",
      "",
      "A poll that closed by itself because every option had passed opens again when you add an option in the future. A poll the organizer closed stays closed.",
      "",
      "Participants are not notified. A change sends the `poll.updated` webhook.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      201: {
        description: "Options added",
        content: {
          "application/json": {
            schema: resolver(pollResponseSchema),
          },
        },
      },
      400: {
        description:
          "Invalid request body, or options that don't fit the poll's `kind` (`VALIDATION_ERROR`), or too many options (`TOO_MANY_OPTIONS`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      409: {
        description: "The poll has been scheduled (`POLL_ALREADY_SCHEDULED`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
    },
  }),
  validator("json", addPollOptionsInputSchema, validationHook),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");
    const input = c.req.valid("json");

    const current = await getPollWithOptions({ pollId, spaceId });
    if (!current) {
      return refusePollEdit(c, "notFound");
    }
    if (current.status === "scheduled") {
      return refusePollEdit(c, "POLL_SCHEDULED");
    }

    const result = await editPoll({
      spaceId,
      input: { pollId },
      readOptionsToAdd: (poll) => parseAddedOptions(poll, input.options),
    });
    if (!result.ok) {
      return refusePollEdit(c, result.reason, result.detail);
    }

    track(
      { id: spaceOwnerId, isGuest: false },
      {
        event: "api:poll_options_add",
        properties: { count: input.options.length },
        groups: { poll: pollId, space: spaceId },
      },
    );
    after(() => flushPostHog());

    return c.json(
      pollResponseSchema.parse(toPollResponseBody(result.poll)),
      201,
    );
  },
);

app.delete(
  "/polls/:pollId/options/:optionId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Remove an option from a poll",
    description: [
      "Removes one option from a poll. **The votes on the option are deleted too.** The poll must belong to the space associated with the API key. Every other option keeps its id and votes.",
      "",
      "To move an option, add the new one with `POST /polls/:pollId/options`, then remove the old one. A poll keeps at least one option, so removing the only one fails with `NO_OPTIONS_LEFT`. Options can be removed until the poll is scheduled.",
      "",
      "Participants are not notified. The `poll.updated` webhook is sent.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Option removed",
        content: {
          "application/json": {
            schema: resolver(deletePollOptionSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      404: {
        description:
          "Poll not found (`POLL_NOT_FOUND`), or the option is not on the poll (`OPTION_NOT_FOUND`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      409: {
        description:
          "The poll has been scheduled (`POLL_ALREADY_SCHEDULED`), or the option is its only one (`NO_OPTIONS_LEFT`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
    },
  }),
  async (c) => {
    const { pollId, optionId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const current = await getPollWithOptions({ pollId, spaceId });
    if (!current) {
      return refusePollEdit(c, "notFound");
    }
    if (current.status === "scheduled") {
      return refusePollEdit(c, "POLL_SCHEDULED");
    }

    const result = await editPoll({
      spaceId,
      input: { pollId, optionsToDelete: [optionId] },
    });
    if (!result.ok) {
      return refusePollEdit(c, result.reason);
    }

    track(
      { id: spaceOwnerId, isGuest: false },
      {
        event: "api:poll_option_delete",
        groups: { poll: pollId, space: spaceId },
      },
    );
    after(() => flushPostHog());

    return c.json(
      deletePollOptionSuccessResponseSchema.parse({
        data: { id: optionId, deleted: true },
      }),
    );
  },
);

app.get(
  "/polls/:pollId/results",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Get poll results",
    description: [
      "Retrieves aggregated voting results for a poll: vote counts per option without individual participant data. Use `GET /polls/:pollId/participants` to list who responded.",
      "",
      "`votes` lists every vote type the poll offers with its count, zero included. `score` is an opaque ranking value: sort by it to order options from best to worst, and use `isTopChoice` or `highScore` to find the leading options. Its formula is not part of the contract, so do not decode it, compare it across polls or threshold on it.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(getPollResultsSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const data = await getPollResults({ pollId, spaceId });

    if (!data) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    return c.json(
      getPollResultsSuccessResponseSchema.parse({
        data: {
          pollId: data.pollId,
          kind: data.kind,
          status: data.status,
          participantCount: data.participantCount,
          options: data.options.map((option) => ({
            ...toOptionResponse(data.kind, option),
            votes: option.votes,
            score: option.score,
            isTopChoice: option.isTopChoice,
          })),
          highScore: data.highScore,
        },
      }),
    );
  },
);

const toParticipantResponse = ({
  pollId,
  kind,
  participant,
}: {
  pollId: string;
  kind: "date" | "time";
  participant: {
    id: string;
    name: string;
    email: string | null;
    createdAt: Date;
    token: string;
    votes: Parameters<typeof toAvailabilitySpans>[0]["votes"];
  };
}) => ({
  id: participant.id,
  name: participant.name,
  email: participant.email,
  createdAt: participant.createdAt.toISOString(),
  editUrl: shareUrl(getPollInvitePath({ pollId, token: participant.token })),
  availability: toAvailabilitySpans({ kind, votes: participant.votes }),
});

app.get(
  "/polls/:pollId/participants",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "List participants",
    description: [
      "Lists every participant of a poll in one response, oldest response first, each with their availability. The poll must belong to the space associated with the API key.",
      "",
      "For aggregate counts per option use the results endpoint.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(getPollParticipantsSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const data = await getPollParticipants({ pollId, spaceId });

    if (!data) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    return c.json(
      getPollParticipantsSuccessResponseSchema.parse({
        data: data.participants.map((participant) =>
          toParticipantResponse({
            pollId: data.pollId,
            kind: data.kind,
            participant,
          }),
        ),
      }),
    );
  },
);

app.get(
  "/polls/:pollId/participants/:participantId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Get a participant",
    description:
      "Returns one participant of a poll with their availability. The poll must belong to the space associated with the API key. This is the endpoint to call from a `poll.participant.*` webhook.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(getPollParticipantSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description:
          "Poll not found (`POLL_NOT_FOUND`) or participant not found (`PARTICIPANT_NOT_FOUND`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId, participantId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const { poll, participant } = await getPollParticipant({
      pollId,
      participantId,
      spaceId,
    });

    if (!poll) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    if (!participant) {
      return c.json(
        apiError(
          "PARTICIPANT_NOT_FOUND",
          "Participant not found or does not belong to this poll.",
        ),
        404,
      );
    }

    return c.json(
      getPollParticipantSuccessResponseSchema.parse({
        data: toParticipantResponse({
          pollId: poll.id,
          kind: poll.kind,
          participant,
        }),
      }),
    );
  },
);

const inviteErrors = {
  notFound: {
    status: 404,
    code: "POLL_NOT_FOUND",
    message: "Poll not found or does not belong to this space.",
  },
  pollClosed: {
    status: 409,
    code: "POLL_NOT_OPEN",
    message: "The poll is not open, so it takes no new invites.",
  },
  paymentRequired: {
    status: 403,
    code: "SPACE_NOT_PRO",
    message: "Email invites require a Pro subscription.",
  },
  alreadyInvited: {
    status: 409,
    code: "ALREADY_INVITED",
    message: "This address already has a pending invite to the poll.",
  },
  alreadyResponded: {
    status: 409,
    code: "ALREADY_RESPONDED",
    message: "Someone with this address has already responded to the poll.",
  },
  dailyLimit: {
    status: 429,
    code: "INVITE_LIMIT_EXCEEDED",
    message: "The space owner has sent the most invites allowed in 24 hours.",
  },
  freeLimit: {
    status: 429,
    code: "INVITE_LIMIT_EXCEEDED",
    message: "The space owner has used their free invites.",
  },
  sendFailed: {
    status: 502,
    code: "INVITE_EMAIL_FAILED",
    message:
      "The invite email could not be confirmed as sent. The invite was removed, so the request can be retried.",
  },
  sendFailedInviteKept: {
    status: 502,
    code: "INVITE_EMAIL_FAILED_INVITE_KEPT",
    message:
      "The invite email could not be confirmed as sent, and the invite could not be removed. Remove it in the app before inviting this address again.",
  },
} as const;

app.post(
  "/polls/:pollId/invites",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Create an invite",
    description: [
      "Invites one person to an open poll by email and responds with `201 Created` and the invite. The poll must belong to the space associated with the API key.",
      "",
      "Each invitee gets a personal `inviteUrl`. A response made through it is tied to the invite, and the form starts with the invitee's email and, when you pass one, their `name` filled in. They can still change both.",
      "",
      "Rallly emails the link on the space owner's behalf and counts it against the space owner's daily invite limit, as invites sent from the app are. When the space sends participant emails itself, nothing is emailed, the limit does not apply, and you deliver `inviteUrl` yourself.",
      "",
      "An address gets one pending invite per poll: inviting it again fails with `ALREADY_INVITED`. An invite removed in the app can be sent again; it gets a new link and the old one stops working.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      201: {
        description: "Invite created",
        content: {
          "application/json": {
            schema: resolver(createPollInviteSuccessResponseSchema),
          },
        },
      },
      400: {
        description: "Invalid request body",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      409: {
        description:
          "The poll is not open (`POLL_NOT_OPEN`), the address already has a pending invite (`ALREADY_INVITED`), or someone with the address has already responded (`ALREADY_RESPONDED`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      429: {
        description:
          "Rate limit exceeded (`RATE_LIMIT_EXCEEDED`), or the space owner's daily invites are used up (`INVITE_LIMIT_EXCEEDED`). The invite limit applies only when Rallly emails the invite.",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      502: {
        description:
          "The invite email could not be confirmed as sent. The mail server may still have delivered it. With `INVITE_EMAIL_FAILED` the invite was removed and its link no longer works, so the request can be retried. With `INVITE_EMAIL_FAILED_INVITE_KEPT` the invite could not be removed either: it stays pending, and its link may have reached the invitee, so inviting the address again fails with `ALREADY_INVITED` until the invite is removed in the app.",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      503: serviceUnavailableResponse,
    },
  }),
  validator("json", createPollInviteInputSchema, validationHook),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");
    const { email, name } = c.req.valid("json");

    const result = await runEffect(
      sendPollInvite({
        pollId,
        spaceId,
        userId: spaceOwnerId,
        email,
        name,
      }),
    );

    if (!result.ok) {
      const error = inviteErrors[result.reason];
      return c.json(apiError(error.code, error.message), error.status);
    }

    const { invite } = result;

    return c.json(
      createPollInviteSuccessResponseSchema.parse({
        data: {
          id: invite.id,
          pollId,
          email: invite.email,
          name: invite.name,
          inviteUrl: invite.inviteUrl,
          createdAt: invite.createdAt.toISOString(),
        },
      }),
      201,
    );
  },
);

app.get(
  "/polls/:pollId/invites",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "List invites",
    description: [
      "Lists every invite to a poll in one response, oldest first, whether it was sent from the app or through the API. The poll must belong to the space associated with the API key and can have any status. Invites removed in the app are not included.",
      "",
      "An invite with a `participantId` has been answered; fetch the response with the participant endpoint. An invite without one is still pending.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(getPollInvitesSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const data = await getPollInvites({ pollId, spaceId });

    if (!data) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    return c.json(
      getPollInvitesSuccessResponseSchema.parse({
        data: data.invites.map((invite) => ({
          id: invite.id,
          pollId: data.pollId,
          email: invite.email,
          name: invite.name,
          inviteUrl: shareUrl(
            getPollInvitePath({ pollId: data.pollId, token: invite.token }),
          ),
          createdAt: invite.createdAt.toISOString(),
          openedAt: invite.openedAt?.toISOString() ?? null,
          participantId: invite.participantId,
        })),
      }),
    );
  },
);

const scheduleErrors = {
  notFound: {
    status: 404,
    code: "POLL_NOT_FOUND",
    message: "Poll not found or does not belong to this space.",
  },
  optionNotFound: {
    status: 400,
    code: "OPTION_NOT_FOUND",
    message: "optionId is not one of the poll's options.",
  },
  unknownParticipants: {
    status: 400,
    code: "UNKNOWN_PARTICIPANT",
    message:
      "notifyParticipantIds contains an id that is not a participant of this poll.",
  },
  alreadyScheduled: {
    status: 409,
    code: "POLL_ALREADY_SCHEDULED",
    message: "The poll has already been scheduled.",
  },
  unassigned: {
    status: 409,
    code: "POLL_UNASSIGNED",
    message: "Nobody is assigned to the poll. Assign it to a member first.",
  },
} as const;

const conferencingErrorStatus = {
  CONFERENCING_NOT_CONNECTED: 400,
  CONFERENCING_MISSING_PERMISSION: 400,
  CONFERENCING_CANNOT_HOST: 400,
  CONFERENCING_FAILED: 502,
} as const;

app.post(
  "/polls/:pollId/schedule",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Schedule a poll",
    description: [
      "Schedules a poll on one of its options: the poll stops taking responses, its status becomes `scheduled` and the calendar event is created, as when the organizer finalizes it in the app. The poll must belong to the space associated with the API key. A poll is scheduled once; scheduling it again fails with `POLL_ALREADY_SCHEDULED`.",
      "",
      "`notify` chooses who Rallly emails the time to: nobody (`none`, the default), every participant with an email address (`all`), or the participants you list in `notifyParticipantIds` (`selected`). The poll organizer gets their own email with the calendar file unless `notifyOrganizer` is `false`.",
      "",
      "When the poll has a video call, the meeting is created first. If the provider fails, nothing is scheduled and the request can be retried.",
      "",
      "Participants who share an email address get one email. When the space sends participant emails itself, Rallly emails no participants and the choice is only recorded. Either way the `poll.scheduled` webhook carries the chosen `notifyParticipantIds`.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Poll scheduled",
        content: {
          "application/json": {
            schema: resolver(schedulePollSuccessResponseSchema),
          },
        },
      },
      400: {
        description:
          "Invalid request body (`VALIDATION_ERROR`), an option that is not on the poll (`OPTION_NOT_FOUND`), a participant id that is not on the poll (`UNKNOWN_PARTICIPANT`), or a video call account that is not connected, lacks permission to create meetings or cannot host (`CONFERENCING_NOT_CONNECTED`, `CONFERENCING_MISSING_PERMISSION`, `CONFERENCING_CANNOT_HOST`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      409: {
        description:
          "The poll has already been scheduled (`POLL_ALREADY_SCHEDULED`), or nobody is assigned to it (`POLL_UNASSIGNED`)",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      429: rateLimitExceededResponse,
      502: {
        description:
          "The video call provider could not create the meeting (`CONFERENCING_FAILED`). The poll was not scheduled, so the request can be retried.",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
      503: serviceUnavailableResponse,
    },
  }),
  validator("json", schedulePollInputSchema, validationHook),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");
    const input = c.req.valid("json");

    const result = await runEffect(
      schedulePoll({
        pollId,
        optionId: input.optionId,
        userId: spaceOwnerId,
        spaceId,
        notify:
          input.notify === "selected"
            ? { mode: "selected", participantIds: input.notifyParticipantIds }
            : { mode: input.notify },
        notifyOrganizer: input.notifyOrganizer,
        source: "api",
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            EmailBudgetStore.layer,
            CalendarEvents.layer,
            ConferencingMeetings.layer,
          ),
        ),
      ),
    );

    if (!result.ok) {
      if (result.reason === "conferencingFailed") {
        return c.json(
          apiError(result.code, result.message),
          conferencingErrorStatus[result.code],
        );
      }
      const error = scheduleErrors[result.reason];
      return c.json(apiError(error.code, error.message), error.status);
    }

    after(() => flushPostHog());

    return c.json(
      schedulePollSuccessResponseSchema.parse({
        data: {
          pollId,
          optionId: input.optionId,
          status: "scheduled",
          notifyParticipantIds: result.notifyParticipantIds,
        },
      }),
    );
  },
);

app.delete(
  "/polls/:pollId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Polls"],
    summary: "Delete a poll",
    description:
      "Deletes a poll by ID. The poll must belong to the space associated with the API key.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Poll deleted successfully",
        content: {
          "application/json": {
            schema: resolver(deletePollSuccessResponseSchema),
          },
        },
      },
      401: unauthorizedResponse,
      403: spaceNotProResponse,
      429: rateLimitExceededResponse,
      503: serviceUnavailableResponse,
      404: {
        description: "Poll not found",
        content: {
          "application/json": {
            schema: resolver(errorResponseSchema),
          },
        },
      },
    },
  }),
  async (c) => {
    const { pollId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    // API keys are space credentials, not a person, so the actor is unknown.
    const result = await runEffect(
      deletePoll({ pollId, spaceId, userId: null }),
    );

    if (!result) {
      return c.json(
        apiError(
          "POLL_NOT_FOUND",
          "Poll not found or does not belong to this space.",
        ),
        404,
      );
    }

    return c.json(
      deletePollSuccessResponseSchema.parse({
        data: {
          id: result.id,
          deleted: true,
        },
      }),
    );
  },
);

app.route("/", contactRoutes);

export { app };

const APP_PREFIX = "/api";

// Requests reach this file two ways: on the public host as `/v1/...` (the
// next.config rewrite keeps the original URL, so that is what arrives here)
// and on the app host as `/api/v1/...`. Both must hit the same Hono routes,
// so the app prefix is stripped before dispatch. The forwarded request is
// built field by field: `new Request(url, request)` drops the method under
// vitest.
async function handler(request: Request) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${APP_PREFIX}/v1`)) {
    return app.fetch(request);
  }
  url.pathname = url.pathname.slice(APP_PREFIX.length);
  return app.fetch(
    new Request(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      duplex: "half",
    } as RequestInit),
  );
}

export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const DELETE = handler;
