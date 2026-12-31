import { resolver } from "hono-openapi";
import type { SpaceTier } from "@/features/space/schema";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { PollQuotaInfo } from "../middleware/poll-quota";
import { errorResponseSchema } from "./schemas";

/** What the API middleware leaves on the context for the handlers. */
export type Env = {
  Variables: {
    apiAuth: {
      spaceId: AuthorizedSpaceId;
      spaceOwnerId: string;
      spaceTier: SpaceTier;
      apiKeyId: string;
    };
    pollQuota?: PollQuotaInfo;
  };
};

export const unauthorizedResponse = {
  description:
    "The API key is missing, invalid, expired or revoked, or its owner is banned. Includes a `WWW-Authenticate` header.",
  headers: {
    "WWW-Authenticate": {
      description: "The bearer challenge, per RFC 6750.",
      schema: { type: "string" as const },
    },
  },
  content: {
    "application/json": {
      schema: resolver(errorResponseSchema),
    },
  },
};

export const spaceNotProResponse = {
  description:
    "The space associated with the API key does not have a Pro subscription",
  content: {
    "application/json": {
      schema: resolver(errorResponseSchema),
    },
  },
};

export const retryAfterHeader = {
  "Retry-After": {
    description: "Seconds to wait before retrying the request.",
    schema: { type: "integer" as const },
  },
};

export const rateLimitExceededResponse = {
  description:
    "Rate limit exceeded. Includes a `Retry-After` header indicating how many seconds to wait before retrying.",
  headers: retryAfterHeader,
  content: {
    "application/json": {
      schema: resolver(errorResponseSchema),
    },
  },
};

export const serviceUnavailableResponse = {
  description:
    "The API is temporarily unavailable, for maintenance or because the rate limit store cannot be reached. Includes a `Retry-After` header. Maintenance responses are sent before the rate limiter runs and carry no `RateLimit-*` headers.",
  headers: retryAfterHeader,
  content: {
    "application/json": {
      schema: resolver(errorResponseSchema),
    },
  },
};

export const errorContent = {
  "application/json": { schema: resolver(errorResponseSchema) },
};

/** The refusals any authenticated endpoint can answer with. */
export const commonResponses = {
  401: unauthorizedResponse,
  403: spaceNotProResponse,
  429: rateLimitExceededResponse,
  503: serviceUnavailableResponse,
};
