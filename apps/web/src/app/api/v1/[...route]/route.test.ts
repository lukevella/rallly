import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

// Mock server-only before any imports that might need it
vi.mock("server-only", () => ({}));

const mockDeletePoll = vi.fn();
const mockCreatePoll = vi.fn();
const mockUpdatePoll = vi.fn();
const mockGetPollResults = vi.fn();
const mockGetPollParticipants = vi.fn();
const mockGetPollParticipant = vi.fn();
const mockListPolls = vi.fn();
const mockGetPollWithOptions = vi.fn();
const mockGetSpaceMemberByEmail = vi.fn();
const mockTrack = vi.fn();
const mockIdentifyGroup = vi.fn();
const mockQueueApiPollQuotaWarning = vi.fn();
const mockSendPollInvite = vi.fn();
const mockSchedulePoll = vi.fn();
const mockGetPollInvites = vi.fn();
const enabledFeatures = vi.hoisted(() => new Set<string>());

const mockGetAvailableConferencingProviders = vi.fn(() => [] as string[]);
const mockGetConnectedConferencingProviders = vi.fn(
  async (_userId: string) => [] as string[],
);

vi.mock("@/features/conferencing/constants", () => ({
  isConferencingEnabled: false,
  getAvailableConferencingProviders: () =>
    mockGetAvailableConferencingProviders(),
}));

vi.mock("@/features/conferencing/data", () => ({
  getConnectedConferencingProviders: (userId: string) =>
    mockGetConnectedConferencingProviders(userId),
  parsePollConferencing: (value: unknown) => value,
}));

vi.mock("@/features/email-queue/mutations", () => ({
  queueEmails: vi.fn(),
}));

vi.mock("@/features/moderation/mutations", async () => {
  const { Effect } = await import("effect");
  return {
    moderateContent: vi.fn(() =>
      Effect.succeed({ verdict: "safe" as const, reason: "" }),
    ),
  };
});

// The mutations are Effects; the stubs lift the mocks' promises, and a
// rejection reaches the route as the defect runEffect rethrows.
vi.mock("@/features/poll/mutations", async () => {
  const { Effect } = await import("effect");
  return {
    deletePoll: (...args: unknown[]) =>
      Effect.promise(() => mockDeletePoll(...args)),
    createPoll: (...args: unknown[]) =>
      Effect.promise(() => mockCreatePoll(...args)).pipe(
        Effect.flatMap((poll) =>
          poll === "left the space"
            ? Effect.fail({ _tag: "NotSpaceMemberError" })
            : Effect.succeed(poll),
        ),
      ),
    updatePoll: (...args: unknown[]) => mockUpdatePoll(...args),
  };
});

vi.mock("@/features/poll/data", () => ({
  getPollResults: (...args: unknown[]) => mockGetPollResults(...args),
  getPollParticipants: (...args: unknown[]) => mockGetPollParticipants(...args),
  getPollParticipant: (...args: unknown[]) => mockGetPollParticipant(...args),
  listPolls: (...args: unknown[]) => mockListPolls(...args),
  getPollWithOptions: (...args: unknown[]) => mockGetPollWithOptions(...args),
}));

vi.mock("@/features/poll/invite/data", () => ({
  getPollInvites: (...args: unknown[]) => mockGetPollInvites(...args),
}));

// Both are Effects the route runs through runEffect; the mocks lift the
// Promise stubs so the tests keep driving them with mockResolvedValue.
vi.mock("@/features/poll/invite/mutations", async () => {
  const { Effect } = await import("effect");
  return {
    sendPollInvite: (...args: unknown[]) =>
      Effect.promise(() => mockSendPollInvite(...args)),
  };
});

// The route provides the budget store's layer to schedulePoll, which is
// stubbed above, so the layer is never built.
vi.mock("@/features/email-budget/service", async () => {
  const { Layer } = await import("effect");
  return { EmailBudgetStore: { layer: Layer.empty } };
});

vi.mock("@/features/calendars/entry/service", async () => {
  const { Layer } = await import("effect");
  return { CalendarEvents: { layer: Layer.empty } };
});

vi.mock("@/features/conferencing/service", async () => {
  const { Layer } = await import("effect");
  return { ConferencingMeetings: { layer: Layer.empty } };
});

vi.mock("@/features/poll/schedule/mutations", async () => {
  const { Effect } = await import("effect");
  return {
    schedulePoll: (...args: unknown[]) =>
      Effect.promise(() => mockSchedulePoll(...args)),
  };
});

vi.mock("@/features/space/member/data", () => ({
  getSpaceMemberByEmail: (...args: unknown[]) =>
    mockGetSpaceMemberByEmail(...args),
}));

// Reached through the contact routes; loads the invite and event emails.
vi.mock("@/features/space/member/mutations", () => ({
  lockMembership: vi.fn(),
}));

// Hoisted so the tests can drive the api-key middleware's lookups without
// importing @rallly/database, which the DAL lint bans outside data/mutations.
const prisma = vi.hoisted(() => ({
  spaceApiKey: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  space: {
    findUnique: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
}));

vi.mock("@rallly/database", () => ({ prisma }));

vi.mock("@rallly/utils/absolute-url", () => ({
  absoluteUrl: (path = "") => `https://example.com${path}`,
  shareUrl: (path: string) => `https://example.com${path}`,
}));

vi.mock("@rallly/utils/nanoid", () => ({
  nanoid: () => "test-poll-id",
}));

vi.mock("next/server", () => ({
  after: vi.fn(),
}));

vi.mock("@/lib/feature-flags/server", () => ({
  isFeatureEnabled: (feature: string) => enabledFeatures.has(feature),
}));

vi.mock("@/features/api-keys/quota/mutations", async (importOriginal) => {
  const { Effect } = await import("effect");
  return {
    ...(await importOriginal<
      typeof import("@/features/api-keys/quota/mutations")
    >()),
    queueApiPollQuotaWarning: (...args: unknown[]) => {
      mockQueueApiPollQuotaWarning(...args);
      return Effect.void;
    },
  };
});

vi.mock("@/lib/kv", async () => ({
  redis: (await import("../../middleware/fake-redis")).createFakeRedis(),
}));

vi.mock("@/lib/posthog", () => ({
  track: (...args: unknown[]) => mockTrack(...args),
  identifyGroup: (...args: unknown[]) => mockIdentifyGroup(...args),
  flushPostHog: vi.fn(),
}));

import { logger } from "@rallly/logger";
import { Effect } from "effect";
import { after } from "next/server";
import { hashApiKey, verifyApiKey } from "@/features/api-keys/utils";
import { moderateContent } from "@/features/moderation/mutations";
import { MAX_POLL_TITLE_LENGTH } from "@/features/poll/constants";
import { MAX_SLOT_GENERATION_DAYS } from "@/lib/datetime/slot-generator";
import { redis } from "@/lib/kv";
import type { FakeRedis } from "../../middleware/fake-redis";
import { RATE_LIMIT_PER_MINUTE } from "../../middleware/rate-limit";
import { createPollRequestExamples } from "../examples";
import {
  createPollInputSchema,
  createPollInviteSuccessResponseSchema,
  deletePollOptionSuccessResponseSchema,
  deletePollSuccessResponseSchema,
  errorResponseSchema,
  getPollInvitesSuccessResponseSchema,
  getPollParticipantSuccessResponseSchema,
  getPollParticipantsSuccessResponseSchema,
  getPollResultsSuccessResponseSchema,
  listPollsSuccessResponseSchema,
  pollResponseSchema,
  schedulePollSuccessResponseSchema,
} from "../schemas";
import { app, GET, POST } from "./route";

const expectMatchesContract = (
  schema: {
    safeParse: (data: unknown) => { success: boolean; error?: unknown };
  },
  body: unknown,
) => {
  const result = schema.safeParse(body);
  expect(result.error).toBeUndefined();
  expect(result.success).toBe(true);
};

// Every failure must be the documented `{ error: { code, message } }` JSON
// envelope, whichever layer produced it (bearer auth, validator, handler,
// notFound, onError).
const expectErrorEnvelope = async (
  res: Response,
  { status, code }: { status: number; code: string },
) => {
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toMatch(/^application\/json/);
  const json = await res.json();
  expectMatchesContract(errorResponseSchema, json);
  expect(json.error.code).toBe(code);
  expect(typeof json.error.message).toBe("string");
  return json as { error: { code: string; message: string } };
};

// Pre-generated test API key fixture. The stored hash deliberately uses the
// deprecated scrypt format so every test in this file exercises the legacy
// verification path that existing production keys depend on.
const testApiKey = "sk_eXzkd84Y_bN24KFwZ_UyiQ0b6zckpNfL2pSdng3r3";
const mockApiKey = {
  id: "api-key-id",
  name: "Test API Key",
  prefix: "eXzkd84Y",
  spaceId: "test-space-id",
  hashedKey:
    "scrypt$16384$8$1$AvCRsm3--6zUOTmMdmM5Jg$4fe1f6de88b70ed9f78aa89752e632cc6ff628194dd42bd34a8cf8e71b23e19ba23ceb9c6371f6eed9129a8afee81bdad8b5b31351162178e2a8b68381102940",
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdAt: new Date("2025-01-01"),
  updatedAt: new Date("2025-01-01"),
  space: {
    ownerId: "test-user-id",
    tier: "pro",
    owner: { banned: false },
  },
};

const timePollResult = {
  id: "test-poll-id",
  title: "Team sync",
  description: null,
  location: null,
  conferencing: null,
  status: "open",
  kind: "time",
  createdAt: new Date("2025-01-10T12:00:00Z"),
  updatedAt: new Date("2025-01-10T12:00:00Z"),
  requireParticipantEmail: false,
  hideParticipants: false,
  hideScores: false,
  disableComments: true,
  allowTentativeVotes: true,
  participantCount: 0,
  user: {
    id: "test-user-id",
    name: "Test User",
    email: "test@example.com",
    image: null,
  },
  options: [
    {
      id: "opt-1",
      startTime: new Date("2027-03-01T09:00:00Z"),
      duration: 30,
    },
  ],
};

describe("API v1 - /polls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enabledFeatures.clear();
    (redis as unknown as FakeRedis).reset();

    // Mock findMany for the timing-safe lookup
    vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([mockApiKey]);
    vi.mocked(prisma.spaceApiKey.findUnique).mockResolvedValue(mockApiKey);
    vi.mocked(prisma.spaceApiKey.update).mockResolvedValue({} as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "test-user-id",
    } as never);
    mockGetSpaceMemberByEmail.mockResolvedValue(null);
    prisma.$queryRaw.mockResolvedValue([{ count: 1 }]);
    prisma.$executeRaw.mockResolvedValue(1);

    // Mock createPoll mutation
    mockCreatePoll.mockResolvedValue({
      id: "test-poll-id",
      title: "Test Poll",
      description: null,
      location: null,
      conferencing: null,
      timeZone: null,
      displayTimeZone: null,
      floating: false,
      status: "open",
      kind: "date",
      createdAt: new Date("2025-01-10T12:00:00Z"),
      updatedAt: new Date("2025-01-10T12:00:00Z"),
      requireParticipantEmail: false,
      hideParticipants: false,
      hideScores: false,
      disableComments: true,
      allowTentativeVotes: true,
      participantCount: 0,
      user: {
        id: "test-user-id",
        name: "Test User",
        email: "test@example.com",
        image: null,
      },
      options: [],
      adminUrl: "https://example.com/polls/test-poll-id",
      inviteUrl: "https://example.com/invite/test-poll-id",
    });
  });

  describe("Authentication", () => {
    it("should return 401 without authorization header", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      await expectErrorEnvelope(res, { status: 401, code: "UNAUTHORIZED" });
      expect(res.headers.get("WWW-Authenticate")).not.toBeNull();
    });

    it("should return 401 with invalid API key", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer invalid_key",
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      await expectErrorEnvelope(res, { status: 401, code: "UNAUTHORIZED" });
      expect(res.headers.get("WWW-Authenticate")).not.toBeNull();
    });

    it("should return 401 with revoked API key", async () => {
      // Revoked keys are filtered out by the database query
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      await expectErrorEnvelope(res, { status: 401, code: "UNAUTHORIZED" });
      expect(res.headers.get("WWW-Authenticate")).not.toBeNull();
    });

    it("should return 401 with expired API key", async () => {
      // Expired keys are filtered out by the database query
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      await expectErrorEnvelope(res, { status: 401, code: "UNAUTHORIZED" });
      expect(res.headers.get("WWW-Authenticate")).not.toBeNull();
    });
  });

  describe("Pro tier enforcement", () => {
    it("should return 403 with SPACE_NOT_PRO when the space is not pro", async () => {
      const hobbyApiKey = {
        ...mockApiKey,
        space: { ...mockApiKey.space, tier: "hobby" },
      };
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([hobbyApiKey]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("SPACE_NOT_PRO");
    });

    it("should not schedule a lastUsedAt write when the space is not pro", async () => {
      const hobbyApiKey = {
        ...mockApiKey,
        hashedKey: hashApiKey(testApiKey),
        lastUsedAt: null,
        space: { ...mockApiKey.space, tier: "hobby" },
      };
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([hobbyApiKey]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(403);
      expect(after).not.toHaveBeenCalled();
    });

    it("should return 200 with a valid key when the space is pro", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
    });
  });

  describe("content moderation", () => {
    it("rejects a flagged poll with INAPPROPRIATE_CONTENT", async () => {
      vi.mocked(moderateContent).mockReturnValueOnce(
        Effect.succeed({
          verdict: "flagged",
          reason: "phishing",
        } as const),
      );

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Verify your account",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      await expectErrorEnvelope(res, {
        status: 400,
        code: "INAPPROPRIATE_CONTENT",
      });
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });
  });

  describe("usage counting", () => {
    const createRequest = (title: string) =>
      app.request("/v1/polls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

    it("counts a created poll without releasing it", async () => {
      const res = await createRequest("Team offsite");

      expect(res.status).toBe(201);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it("releases the slot when the poll fails to save", async () => {
      mockCreatePoll.mockRejectedValueOnce(new Error("insert failed"));

      const res = await createRequest("Team offsite");

      expect(res.status).toBe(500);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it("does not count a rejected request", async () => {
      vi.mocked(moderateContent).mockReturnValueOnce(
        Effect.succeed({
          verdict: "flagged",
          reason: "phishing",
        } as const),
      );

      const res = await createRequest("Verify your account");

      expect(res.status).toBe(400);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe("poll quota", () => {
    const authHeaders = {
      Authorization: `Bearer ${testApiKey}`,
      "Content-Type": "application/json",
    };

    const createRequest = (body: unknown) =>
      app.request("/v1/polls", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(body),
      });

    const validDatePoll = {
      title: "Team offsite",
      kind: "date",
      options: [{ date: "2025-01-15" }],
    };

    const mockQuota = ({
      used,
      override = null,
    }: {
      used: number;
      override?: number | null;
    }) => {
      prisma.space.findUnique.mockResolvedValue({
        name: "Test Space",
        apiPollQuotaOverride: override,
        owner: {
          email: "owner@example.com",
          locale: "en",
          banned: false,
          deletedAt: null,
        },
        subscriptions: [],
        usage: used > 0 ? [{ count: used }] : [],
      });
    };

    // The reservation's tagged template takes spaceId, period, then the
    // limit twice.
    const reservedLimits = () => {
      const [, , , first, second] = prisma.$queryRaw.mock.calls[0] ?? [];
      return [first, second];
    };

    const runAfterCallbacks = async () => {
      for (const [callback] of vi.mocked(after).mock.calls) {
        await (callback as () => unknown)();
      }
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-30T23:00:00.000Z"));
      onTestFinished(() => {
        vi.useRealTimers();
      });
    });

    describe("with the capability on", () => {
      beforeEach(() => {
        enabledFeatures.add("apiPollQuota");
      });

      it("reports the quota on poll creation", async () => {
        mockQuota({ used: 12 });

        const res = await createRequest({ kind: "date" });

        expect(res.status).toBe(400);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBe("50");
        expect(res.headers.get("X-Poll-Quota-Used")).toBe("12");
        expect(res.headers.get("X-Poll-Quota-Reset")).toBe(
          "2026-12-01T00:00:00.000Z",
        );
      });

      it("does not read the quota on other endpoints", async () => {
        mockGetPollWithOptions.mockResolvedValue(null);

        const res = await app.request("/v1/polls/some-poll", {
          headers: { Authorization: `Bearer ${testApiKey}` },
        });

        expect(res.status).toBe(404);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBeNull();
        expect(prisma.space.findUnique).not.toHaveBeenCalled();
      });

      it("refuses a poll at the limit without creating it", async () => {
        mockQuota({ used: 50 });
        prisma.$queryRaw.mockResolvedValue([]);

        const res = await createRequest(validDatePoll);

        const json = await expectErrorEnvelope(res, {
          status: 429,
          code: "POLL_QUOTA_EXCEEDED",
        });
        expect(json.error.message).toContain(
          "https://example.com/settings/api-keys",
        );
        expect(res.headers.get("Retry-After")).toBe("3600");
        expect(reservedLimits()).toEqual([50, 50]);
        expect(res.headers.get("X-Poll-Quota-Used")).toBe("50");
        expect(mockCreatePoll).not.toHaveBeenCalled();
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
        expect(mockQueueApiPollQuotaWarning).not.toHaveBeenCalled();
        expect(mockTrack).toHaveBeenCalledWith(
          { id: "test-user-id", isGuest: false },
          expect.objectContaining({
            event: "api_poll_quota:limit_reach",
            groups: { space: "test-space-id" },
          }),
        );
      });

      it("creates a poll under the limit and reports the new count", async () => {
        mockQuota({ used: 39 });
        prisma.$queryRaw.mockResolvedValue([{ count: 40 }]);

        const res = await createRequest(validDatePoll);

        expect(res.status).toBe(201);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBe("50");
        expect(res.headers.get("X-Poll-Quota-Used")).toBe("40");
        expect(mockCreatePoll).toHaveBeenCalledTimes(1);
        expect(reservedLimits()).toEqual([50, 50]);
        expect(mockTrack).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ event: "api_poll_quota:limit_reach" }),
        );

        expect(mockQueueApiPollQuotaWarning).not.toHaveBeenCalled();
        await runAfterCallbacks();
        expect(mockQueueApiPollQuotaWarning).toHaveBeenCalledWith({
          spaceId: "test-space-id",
          limit: 50,
          count: 40,
          now: new Date("2026-11-30T23:00:00.000Z"),
        });
      });

      it("reserves against the override when it is higher", async () => {
        mockQuota({ used: 120, override: 500 });
        prisma.$queryRaw.mockResolvedValue([{ count: 121 }]);

        const res = await createRequest(validDatePoll);

        expect(res.status).toBe(201);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBe("500");
        expect(res.headers.get("X-Poll-Quota-Used")).toBe("121");
        expect(reservedLimits()).toEqual([500, 500]);
      });

      it("releases the slot once and answers 500 when the poll fails to save", async () => {
        mockQuota({ used: 10 });
        prisma.$queryRaw.mockResolvedValue([{ count: 11 }]);
        mockCreatePoll.mockRejectedValueOnce(new Error("insert failed"));

        const res = await createRequest(validDatePoll);

        await expectErrorEnvelope(res, { status: 500, code: "INTERNAL_ERROR" });
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
        await runAfterCallbacks();
        expect(mockQueueApiPollQuotaWarning).not.toHaveBeenCalled();
      });

      it("releases the slot and answers 400 when the organizer has just left", async () => {
        mockQuota({ used: 10 });
        prisma.$queryRaw.mockResolvedValue([{ count: 11 }]);
        mockCreatePoll.mockResolvedValueOnce("left the space");

        const res = await createRequest(validDatePoll);

        await expectErrorEnvelope(res, {
          status: 400,
          code: "ORGANIZER_NOT_MEMBER",
        });
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      });

      it("never reserves for a request that fails validation", async () => {
        mockQuota({ used: 10 });

        const schemaRejection = await createRequest({ kind: "date" });
        expect(schemaRejection.status).toBe(400);

        const unknownOrganizer = await createRequest({
          ...validDatePoll,
          organizer: { email: "stranger@example.com" },
        });
        const unknownOrganizerJson = await unknownOrganizer.json();
        expect(unknownOrganizerJson.error.code).toBe("ORGANIZER_NOT_MEMBER");

        vi.mocked(moderateContent).mockReturnValueOnce(
          Effect.succeed({
            verdict: "flagged",
            reason: "phishing",
          } as const),
        );
        const moderationRejection = await createRequest(validDatePoll);
        expect(moderationRejection.status).toBe(400);

        const tooManyOptions = await createRequest({
          title: "Too many",
          kind: "date",
          options: Array.from({ length: 101 }, (_, i) => ({
            date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
          })),
        });
        expect(tooManyOptions.status).toBe(400);

        expect(prisma.$queryRaw).not.toHaveBeenCalled();
      });

      it("still deletes a poll at the limit", async () => {
        mockQuota({ used: 50 });
        mockDeletePoll.mockResolvedValue({ id: "test-poll-id" });

        const res = await app.request("/v1/polls/test-poll-id", {
          method: "DELETE",
          headers: { Authorization: `Bearer ${testApiKey}` },
        });

        expect(res.status).toBe(200);
        expect(mockDeletePoll).toHaveBeenCalledTimes(1);
        expect(prisma.space.findUnique).not.toHaveBeenCalled();
        expect(prisma.$queryRaw).not.toHaveBeenCalled();
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
      });

      it("reports the raw count when usage is above the limit", async () => {
        mockQuota({ used: 300 });
        prisma.$queryRaw.mockResolvedValue([]);

        const res = await createRequest(validDatePoll);

        expect(res.status).toBe(429);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBe("50");
        expect(res.headers.get("X-Poll-Quota-Used")).toBe("300");
      });
    });

    describe("with the capability off", () => {
      it("sends no quota headers and counts without a limit", async () => {
        prisma.$queryRaw.mockResolvedValue([{ count: 300 }]);

        const res = await createRequest(validDatePoll);

        expect(res.status).toBe(201);
        expect(res.headers.get("X-Poll-Quota-Limit")).toBeNull();
        expect(res.headers.get("X-Poll-Quota-Used")).toBeNull();
        expect(res.headers.get("X-Poll-Quota-Reset")).toBeNull();
        expect(prisma.space.findUnique).not.toHaveBeenCalled();
        expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
        expect(reservedLimits()).toEqual([null, null]);
        await runAfterCallbacks();
        expect(mockQueueApiPollQuotaWarning).not.toHaveBeenCalled();
      });
    });
  });

  describe("banned owner", () => {
    it("rejects a valid key when the space owner is banned", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          hashedKey: hashApiKey(testApiKey),
          space: { ...mockApiKey.space, owner: { banned: true } },
        },
      ]);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      await expectErrorEnvelope(res, { status: 401, code: "UNAUTHORIZED" });
      expect(after).not.toHaveBeenCalled();
    });
  });

  describe("lastUsedAt throttling", () => {
    it("should not schedule a write when lastUsedAt is recent", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          hashedKey: hashApiKey(testApiKey),
          lastUsedAt: new Date(Date.now() - 30_000),
        },
      ]);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).not.toBe(401);
      expect(after).not.toHaveBeenCalled();
    });

    it("should schedule a write when lastUsedAt is stale", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          hashedKey: hashApiKey(testApiKey),
          lastUsedAt: new Date(Date.now() - 120_000),
        },
      ]);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).not.toBe(401);
      expect(after).toHaveBeenCalledTimes(1);
    });

    it("should schedule a write when lastUsedAt is null", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          hashedKey: hashApiKey(testApiKey),
          lastUsedAt: null,
        },
      ]);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).not.toBe(401);
      expect(after).toHaveBeenCalledTimes(1);
    });

    it("should still re-hash a legacy key when lastUsedAt is recent", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          lastUsedAt: new Date(Date.now() - 30_000),
        },
      ]);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).not.toBe(401);
      expect(after).toHaveBeenCalledTimes(1);
    });
  });

  describe("Hash migration (scrypt -> sha256)", () => {
    // The lastUsedAt/re-hash update runs in an after() callback; invoke the
    // captured callbacks to simulate the post-response phase
    const flushAfterCallbacks = async () => {
      for (const [callback] of vi.mocked(after).mock.calls) {
        await (callback as () => Promise<unknown>)();
      }
    };

    it("should authenticate a legacy scrypt-hashed key and re-hash it to sha256", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      await flushAfterCallbacks();

      expect(prisma.spaceApiKey.update).toHaveBeenCalledWith({
        where: { id: mockApiKey.id },
        data: expect.objectContaining({
          hashedKey: expect.stringMatching(/^sha256\$/),
        }),
      });

      // The re-hashed value must still verify the original key
      const updateCall = vi.mocked(prisma.spaceApiKey.update).mock.calls[0];
      const newHash = updateCall?.[0]?.data?.hashedKey as string;
      expect(await verifyApiKey(testApiKey, newHash)).toBe(true);
    });

    it("should authenticate a sha256-hashed key without re-hashing", async () => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        { ...mockApiKey, hashedKey: hashApiKey(testApiKey) },
      ]);

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      await flushAfterCallbacks();

      expect(prisma.spaceApiKey.update).toHaveBeenCalledWith({
        where: { id: mockApiKey.id },
        data: { lastUsedAt: expect.any(Date) },
      });
    });
  });

  describe("Create poll with dates", () => {
    it("should create a poll with date options", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team offsite",
          kind: "date",
          options: [
            { date: "2025-01-15" },
            { date: "2025-01-16" },
            { date: "2025-01-17" },
          ],
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.id).toBe("test-poll-id");
      expect(json.data.adminUrl).toBe("https://example.com/polls/test-poll-id");
      expect(json.data.inviteUrl).toBe(
        "https://example.com/invite/test-poll-id",
      );

      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Team offsite",
          options: [
            {
              startTime: new Date("2025-01-15T00:00:00.000Z"),
              duration: 0,
            },
            {
              startTime: new Date("2025-01-16T00:00:00.000Z"),
              duration: 0,
            },
            {
              startTime: new Date("2025-01-17T00:00:00.000Z"),
              duration: 0,
            },
          ],
        }),
      );
    });

    it("should respond 201 with the settings, organizer and participantCount round-tripped", async () => {
      mockCreatePoll.mockResolvedValueOnce({
        id: "test-poll-id",
        title: "Team offsite",
        description: null,
        location: null,
        timeZone: null,
        displayTimeZone: null,
        floating: false,
        status: "open",
        kind: "date",
        createdAt: new Date("2025-01-10T12:00:00Z"),
        updatedAt: new Date("2025-01-10T12:00:00Z"),
        requireParticipantEmail: true,
        hideParticipants: true,
        hideScores: true,
        resultsVisibility: "afterResponse",
        disableComments: false,
        allowTentativeVotes: true,
        participantCount: 0,
        user: {
          id: "test-user-id",
          name: "Test User",
          email: "test@example.com",
          image: null,
        },
        options: [],
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team offsite",
          kind: "date",
          options: [{ date: "2025-01-15" }],
          requireEmail: true,
          hideParticipants: true,
          hideScores: true,
          disableComments: false,
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data).toMatchObject({
        requireEmail: true,
        hideParticipants: true,
        hideScores: true,
        resultsVisibility: "afterResponse",
        disableComments: false,
        allowTentativeVotes: true,
        participantCount: 0,
        updatedAt: "2025-01-10T12:00:00.000Z",
        organizer: {
          id: "test-user-id",
          name: "Test User",
          email: "test@example.com",
          image: null,
        },
      });
      expect(json).not.toHaveProperty("data.user");

      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          requireParticipantEmail: true,
          hideParticipants: true,
          resultsVisibility: "afterResponse",
          disableComments: false,
        }),
      );
    });

    it("should create a yes/no poll when tentative votes are turned off", async () => {
      mockCreatePoll.mockResolvedValueOnce({
        id: "test-poll-id",
        title: "Team offsite",
        description: null,
        location: null,
        timeZone: null,
        displayTimeZone: null,
        floating: false,
        status: "open",
        kind: "date",
        createdAt: new Date("2025-01-10T12:00:00Z"),
        updatedAt: new Date("2025-01-10T12:00:00Z"),
        requireParticipantEmail: false,
        hideParticipants: false,
        hideScores: false,
        disableComments: true,
        allowTentativeVotes: false,
        participantCount: 0,
        user: {
          id: "test-user-id",
          name: "Test User",
          email: "test@example.com",
          image: null,
        },
        options: [],
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team offsite",
          kind: "date",
          options: [{ date: "2025-01-15" }],
          allowTentativeVotes: false,
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.allowTentativeVotes).toBe(false);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({ allowTentativeVotes: false }),
      );
    });

    it("should track poll creation with source api and kind date", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team offsite",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockTrack).toHaveBeenCalledWith(
        { id: "test-user-id", isGuest: false },
        expect.objectContaining({
          event: "poll_create",
          properties: expect.objectContaining({
            kind: "date",
            source: "api",
            apiVersion: "v1",
            pollId: "test-poll-id",
          }),
          groups: { poll: "test-poll-id", space: "test-space-id" },
        }),
      );
      expect(mockIdentifyGroup).toHaveBeenCalledWith(
        expect.objectContaining({
          groupType: "poll",
          groupKey: "test-poll-id",
          properties: expect.objectContaining({ kind: "date" }),
        }),
      );
    });

    it("should save location when provided", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team offsite",
          location: "Conference Room A",
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Team offsite",
          location: "Conference Room A",
        }),
      );
    });

    it("stores a custom video call and echoes it back", async () => {
      mockCreatePoll.mockImplementationOnce(async (input) => ({
        id: "test-poll-id",
        title: input.title,
        description: null,
        location: null,
        conferencing: input.conferencing,
        timeZone: null,
        displayTimeZone: null,
        floating: false,
        status: "open",
        kind: "date",
        createdAt: new Date("2025-01-10T12:00:00Z"),
        updatedAt: new Date("2025-01-10T12:00:00Z"),
        requireParticipantEmail: false,
        hideParticipants: false,
        hideScores: false,
        disableComments: true,
        allowTentativeVotes: true,
        participantCount: 0,
        user: null,
        options: [],
      }));
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          conferencing: {
            provider: "custom",
            label: "Microsoft Teams",
            uri: "https://teams.microsoft.com/l/meetup-join/abc",
          },
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          conferencing: {
            provider: "custom",
            label: "Microsoft Teams",
            uri: "https://teams.microsoft.com/l/meetup-join/abc",
          },
        }),
      );
      const body = await res.json();
      expect(body.data.conferencing).toEqual({
        provider: "custom",
        label: "Microsoft Teams",
        uri: "https://teams.microsoft.com/l/meetup-join/abc",
      });
    });

    it("rejects a non-http custom link", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          conferencing: {
            provider: "custom",
            label: "Call",
            uri: "javascript:alert(1)",
          },
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(400);
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("rejects a provider the instance does not offer", async () => {
      mockGetAvailableConferencingProviders.mockReturnValueOnce([]);
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          conferencing: { provider: "zoom" },
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("CONFERENCING_UNAVAILABLE");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("rejects a provider the organizer has not connected", async () => {
      mockGetAvailableConferencingProviders.mockReturnValueOnce(["zoom"]);
      mockGetConnectedConferencingProviders.mockResolvedValueOnce([]);
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          conferencing: { provider: "zoom" },
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("CONFERENCING_NOT_CONNECTED");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("stores a connected provider", async () => {
      mockGetAvailableConferencingProviders.mockReturnValueOnce(["zoom"]);
      mockGetConnectedConferencingProviders.mockResolvedValueOnce(["zoom"]);
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          conferencing: { provider: "zoom" },
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({ conferencing: { provider: "zoom" } }),
      );
    });

    it("should return error when too many date options", async () => {
      const dates = Array.from({ length: 101 }, (_, i) => {
        const date = new Date(2025, 0, 1 + i);
        return date.toISOString().split("T")[0];
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: dates.map((date) => ({ date })),
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe("TOO_MANY_OPTIONS");
    });

    it("should remove duplicate dates instead of rejecting them", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [
            { date: "2025-01-15" },
            { date: "2025-01-16" },
            { date: "2025-01-15" },
            { date: "2025-01-17" },
          ],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          options: [
            { startTime: new Date("2025-01-15T00:00:00.000Z"), duration: 0 },
            { startTime: new Date("2025-01-16T00:00:00.000Z"), duration: 0 },
            { startTime: new Date("2025-01-17T00:00:00.000Z"), duration: 0 },
          ],
        }),
      );
    });
  });

  describe("Create poll with time options", () => {
    it("should create a poll with time slot options", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          options: [
            { startTime: "2025-01-15T09:00:00Z" },
            { startTime: "2025-01-15T10:00:00Z" },
          ],
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.id).toBe("test-poll-id");

      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Team sync",
          timeZone: "Europe/London",
        }),
      );
    });

    it("should track poll creation with source api and kind time", async () => {
      mockCreatePoll.mockResolvedValueOnce({
        id: "test-poll-id",
        title: "Team sync",
        description: null,
        location: null,
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
        floating: false,
        status: "open",
        kind: "time",
        createdAt: new Date("2025-01-10T12:00:00Z"),
        updatedAt: new Date("2025-01-10T12:00:00Z"),
        requireParticipantEmail: false,
        hideParticipants: false,
        hideScores: false,
        disableComments: true,
        allowTentativeVotes: true,
        participantCount: 0,
        user: {
          id: "test-user-id",
          name: "Test User",
          email: "test@example.com",
          image: null,
        },
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
          },
        ],
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          options: [{ startTime: "2025-01-15T09:00:00Z" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockTrack).toHaveBeenCalledWith(
        { id: "test-user-id", isGuest: false },
        expect.objectContaining({
          event: "poll_create",
          properties: expect.objectContaining({
            kind: "time",
            source: "api",
            apiVersion: "v1",
          }),
        }),
      );
      expect(mockIdentifyGroup).toHaveBeenCalledWith(
        expect.objectContaining({
          properties: expect.objectContaining({ kind: "time" }),
        }),
      );
    });

    it("should create poll without timezone when not provided in request", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          options: [{ startTime: "2025-01-15T09:00:00Z" }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          timeZone: undefined,
        }),
      );
    });

    it("rejects an offsetless startTime without a timeZone", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          options: [{ startTime: "2027-03-01T09:00:00" }],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("timeZone");
      expect(json.error.message).toContain("offset");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("rejects a generator without a timeZone", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Weekly standup",
          kind: "time",
          duration: 30,
          generators: [
            {
              startDate: "2027-03-01",
              endDate: "2027-03-05",
              from: "09:00",
              to: "12:00",
            },
          ],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("timeZone");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("creates an unpinned poll from an offset startTime without a timeZone", async () => {
      mockCreatePoll.mockResolvedValueOnce({
        ...timePollResult,
        timeZone: "UTC",
        displayTimeZone: null,
        floating: false,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2027-03-01T08:00:00Z"),
            duration: 30,
          },
        ],
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          options: [{ startTime: "2027-03-01T09:00:00+01:00" }],
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      const params = mockCreatePoll.mock.calls[0][0];
      expect(params.timeZone).toBeUndefined();
      expect(params.displayTimeZone).toBeNull();
      expect(params.options).toEqual([
        { startTime: new Date("2027-03-01T08:00:00.000Z"), duration: 30 },
      ]);
      expect(json.data.options[0].startTime).toBe("2027-03-01T08:00:00.000Z");
      expect(json.data.floating).toBe(false);
      expect(json.data.displayTimeZone).toBeNull();
      expect(json.data.timeZone).toBe("UTC");
    });

    it("pins the poll to the displayTimeZone it is sent", async () => {
      mockCreatePoll.mockResolvedValueOnce({
        ...timePollResult,
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
        floating: false,
      });

      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          displayTimeZone: "Europe/London",
          options: [{ startTime: "2027-03-01T09:00:00" }],
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          timeZone: "Europe/London",
          displayTimeZone: "Europe/London",
        }),
      );
      expect(json.data.displayTimeZone).toBe("Europe/London");
      expect(json.data.timeZone).toBe("Europe/London");
      expect(json.data.floating).toBe(false);
    });

    it("rejects a displayTimeZone that is not an IANA zone", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          displayTimeZone: "Mars/Olympus",
          options: [{ startTime: "2027-03-01T09:00:00" }],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("displayTimeZone");
    });

    it("reports a legacy floating poll with no zone", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...timePollResult,
        timeZone: null,
        displayTimeZone: null,
        floating: true,
      });

      const res = await app.request("/v1/polls/test-poll-id", {
        headers: { Authorization: `Bearer ${testApiKey}` },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.floating).toBe(true);
      expect(json.data.displayTimeZone).toBeNull();
      expect(json.data.timeZone).toBeNull();
    });

    it("reports timeZone as the entry zone, apart from the display zone", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...timePollResult,
        timeZone: "Europe/London",
        displayTimeZone: null,
        floating: false,
      });

      const res = await app.request("/v1/polls/test-poll-id", {
        headers: { Authorization: `Bearer ${testApiKey}` },
      });

      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.timeZone).toBe("Europe/London");
      expect(json.data.displayTimeZone).toBeNull();
      expect(json.data.floating).toBe(false);
    });

    it("should return error for invalid timezone", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          timeZone: "Invalid/Timezone",
          options: [{ startTime: "2025-01-15T09:00:00Z" }],
        }),
      });

      expect(res.status).toBe(400);
    });

    it("should create poll with slot generator", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Weekly standup",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            {
              startDate: "2025-01-20",
              endDate: "2025-01-22",
              days: ["mon", "tue", "wed"],
              from: "09:00",
              to: "10:00",
            },
          ],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalled();
    });

    it("should reject a slot generator range longer than the supported limit", async () => {
      // A 516-day range, one Sunday slot each week (~74 slots). Deliberately
      // under MAX_POLL_OPTIONS so TOO_MANY_OPTIONS can't mask it: only the
      // range check rejects this. The old code silently truncated to ~52 slots
      // and returned them as a successful poll.
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Way too long",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            {
              startDate: "2025-01-01",
              endDate: "2026-06-01",
              days: ["sun"],
              from: "09:00",
              to: "09:30",
            },
          ],
        }),
      });

      // Rejected up front by validation, not silently truncated into a poll.
      // Assert the error targets endDate + names the limit so an unrelated 400
      // (e.g. TOO_MANY_OPTIONS) can't mask a regression.
      expect(res.status).toBe(400);
      expect(mockCreatePoll).not.toHaveBeenCalled();
      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("endDate");
      expect(json.error.message).toContain(String(MAX_SLOT_GENERATION_DAYS));
    });

    it("should reject a slot generator range where endDate precedes startDate", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Reversed range",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            {
              startDate: "2025-06-01",
              endDate: "2025-01-01",
              days: ["mon"],
              from: "09:00",
              to: "10:00",
            },
          ],
        }),
      });

      expect(res.status).toBe(400);
      expect(mockCreatePoll).not.toHaveBeenCalled();
      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("endDate");
    });

    it("should reject a range spanning exactly MAX_SLOT_GENERATION_DAYS", async () => {
      // The generator processes days inclusively, so a span equal to the cap is
      // one day too many — the boundary must reject, not truncate.
      const start = new Date(Date.UTC(2025, 0, 1));
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + MAX_SLOT_GENERATION_DAYS);
      const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Boundary range",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            {
              startDate: toIsoDate(start),
              endDate: toIsoDate(end),
              days: ["sun"],
              from: "09:00",
              to: "09:30",
            },
          ],
        }),
      });

      expect(res.status).toBe(400);
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });
    it("should let a slot override the poll duration", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
          options: [
            { startTime: "2025-01-15T09:00:00Z" },
            { startTime: "2025-01-15T10:00:00Z", duration: 45 },
          ],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          options: [
            { startTime: new Date("2025-01-15T09:00:00Z"), duration: 30 },
            { startTime: new Date("2025-01-15T10:00:00Z"), duration: 45 },
          ],
        }),
      );
    });

    it("should accept slots that each carry a duration when the poll has no default", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          options: [{ startTime: "2025-01-15T09:00:00Z", duration: 45 }],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          options: [
            { startTime: new Date("2025-01-15T09:00:00Z"), duration: 45 },
          ],
        }),
      );
    });

    it("should name the slot that has no duration when the poll has no default", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          options: [
            { startTime: "2025-01-15T09:00:00Z", duration: 45 },
            { startTime: "2025-01-15T10:00:00Z" },
          ],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("options.1.duration");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should require a poll duration when generators are used", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Weekly standup",
          kind: "time",
          generators: [
            {
              startDate: "2025-01-20",
              endDate: "2025-01-22",
              from: "09:00",
              to: "10:00",
            },
          ],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("duration");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should require options or generators on a time poll", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Team sync",
          kind: "time",
          duration: 30,
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("options");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should default a generator to every day of the week", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Any day",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            {
              // Saturday to Sunday
              startDate: "2025-01-18",
              endDate: "2025-01-19",
              from: "09:00",
              to: "09:30",
            },
          ],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          options: [
            { startTime: new Date("2025-01-18T09:00:00Z"), duration: 30 },
            { startTime: new Date("2025-01-19T09:00:00Z"), duration: 30 },
          ],
        }),
      );
    });

    it("should append generated slots to explicit ones and drop duplicates", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Mixed",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          options: [{ startTime: "2025-01-20T09:00:00" }],
          generators: [
            {
              startDate: "2025-01-20",
              endDate: "2025-01-20",
              days: ["mon"],
              from: "09:00",
              to: "10:00",
            },
          ],
        }),
      });

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          options: [
            { startTime: new Date("2025-01-20T09:00:00Z"), duration: 30 },
            { startTime: new Date("2025-01-20T09:30:00Z"), duration: 30 },
          ],
        }),
      );
    });

    it.each([
      {
        reason: "the window ends before it starts",
        generator: { from: "12:00", to: "09:00" },
        path: "generators.0.to",
      },
      {
        reason: "the window is shorter than the duration",
        generator: { from: "09:00", to: "09:15" },
        path: "generators.0.to",
      },
      {
        reason: "the range contains none of the listed days",
        // 2025-01-20 to 2025-01-22 is Monday to Wednesday
        generator: { from: "09:00", to: "10:00", days: ["sat", "sun"] },
        path: "generators.0.days",
      },
    ])("should reject a generator at validation when $reason", async ({
      generator,
      path,
    }) => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Bad generator",
          kind: "time",
          duration: 30,
          timeZone: "Europe/London",
          generators: [
            { startDate: "2025-01-20", endDate: "2025-01-22", ...generator },
          ],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain(path);
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });
  });

  describe("Validation", () => {
    it("should return error when options are missing", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
        }),
      });

      expect(res.status).toBe(400);
    });

    it("should return error when a date poll carries time fields", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
          timeZone: "Europe/London",
          duration: 30,
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("timeZone");
      expect(json.error.message).toContain("duration");
    });

    it("should return error when title is missing", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(400);
    });

    it("should reject unknown fields such as spaceId instead of ignoring them", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
          spaceId: "some-other-space",
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("spaceId");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it.each([
      {
        level: "organizer",
        body: {
          title: "Test Poll",
          kind: "date",
          options: [{ date: "2025-01-15" }],
          organizer: { email: "a@example.com", name: "Ann" },
        },
        message: 'organizer: Unrecognized key: "name"',
      },
      {
        level: "time poll",
        body: {
          title: "Test Poll",
          kind: "time",
          duration: 30,
          options: [{ startTime: "2025-01-15T09:00:00Z" }],
          timezone: "Europe/London",
        },
        message: 'Unrecognized key: "timezone"',
      },
      {
        level: "slot generator",
        body: {
          title: "Test Poll",
          kind: "time",
          duration: 30,
          generators: [
            {
              startDate: "2025-01-13",
              endDate: "2025-01-17",
              days: ["mon"],
              from: "09:00",
              to: "12:00",
              step: 60,
            },
          ],
        },
        message: 'generators.0: Unrecognized key: "step"',
      },
    ])("should reject unknown fields nested in the $level object", async ({
      body,
      message,
    }) => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify(body),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain(message);
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should reject a title longer than the maximum length", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "x".repeat(MAX_POLL_TITLE_LENGTH + 1),
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toMatch(/^title: /);
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should accept a title at the maximum length", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "x".repeat(MAX_POLL_TITLE_LENGTH),
          kind: "date",
          options: [{ date: "2025-01-15" }],
        }),
      });

      expect(res.status).toBe(201);
    });

    it("should return error when dates array is empty", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testApiKey}`,
        },
        body: JSON.stringify({
          title: "Test Poll",
          kind: "date",
          options: [],
        }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("Route handler path prefix", () => {
    it("should serve /v1 as delivered by the API host rewrite", async () => {
      const res = await GET(new Request("https://api.example.com/v1/openapi"));

      expect(res.status).toBe(200);
      expect((await res.json()).info.title).toBe("Rallly API");
    });

    it("should serve /api/v1 on the app host by stripping the prefix", async () => {
      const res = await GET(new Request("https://example.com/api/v1/openapi"));

      expect(res.status).toBe(200);
      expect((await res.json()).info.title).toBe("Rallly API");
    });

    it("should keep the method and body when stripping the prefix", async () => {
      const res = await POST(
        new Request("https://example.com/api/v1/polls", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${testApiKey}`,
          },
          body: JSON.stringify({
            title: "Forwarded through the prefix handler",
            kind: "date",
            options: [{ date: "2027-03-01" }],
          }),
        }),
      );

      expect(res.status).toBe(201);
      expect(mockCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Forwarded through the prefix handler",
        }),
      );
    });
  });

  describe("OpenAPI poll quota", () => {
    // The capability is read when the route module loads, so each state
    // needs a fresh import.
    async function specWithPollQuota(enabled: boolean) {
      vi.resetModules();
      if (enabled) {
        enabledFeatures.add("apiPollQuota");
      }
      const { app: freshApp } = await import("./route");
      const res = await freshApp.request("/v1/openapi");
      expect(res.status).toBe(200);
      return res.json();
    }

    it("describes the quota where it is enforced", async () => {
      const spec = await specWithPollQuota(true);
      const create = spec.paths["/v1/polls"].post;

      expect(spec.info.description).toContain("## Poll quota");
      expect(spec.info.description).toContain("`POLL_QUOTA_EXCEEDED`");
      expect(Object.keys(create.responses["201"].headers)).toEqual([
        "X-Poll-Quota-Limit",
        "X-Poll-Quota-Used",
        "X-Poll-Quota-Reset",
      ]);
      expect(create.responses["429"].description).toContain(
        "POLL_QUOTA_EXCEEDED",
      );
    });

    it("leaves the quota out where it is not enforced", async () => {
      const spec = await specWithPollQuota(false);
      const create = spec.paths["/v1/polls"].post;

      expect(spec.info.description).not.toContain("Poll quota");
      expect(spec.info.description).not.toContain("POLL_QUOTA_EXCEEDED");
      expect(create.responses["201"].headers).toBeUndefined();
      expect(create.responses["429"].description).not.toContain(
        "POLL_QUOTA_EXCEEDED",
      );
    });
  });

  describe("OpenAPI endpoints", () => {
    it("should return OpenAPI spec", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.info.title).toBe("Rallly API");
      expect(json.info.version).toBe("1.0.0");
    });

    it("should state the versioning policy and point the playground at this origin's /api prefix when there is no API host", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.info.description).toContain("## Versioning");
      expect(json.info.description).toContain("new version prefix");
      expect(json.servers).toEqual([{ url: "https://example.com/api" }]);
    });

    it("should include create poll request examples that match the input schema", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      const json = await res.json();
      const media =
        json.paths["/v1/polls"].post.requestBody.content["application/json"];
      expect(Object.keys(media.examples)).toEqual(
        Object.keys(createPollRequestExamples),
      );

      for (const example of Object.values(createPollRequestExamples)) {
        const result = createPollInputSchema.safeParse(example.value);
        expect(result.error).toBeUndefined();
        expect(result.success).toBe(true);
      }
    });

    it("should emit schema descriptions, examples and named components", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      const json = await res.json();
      const schemas = json.components.schemas;

      expect(Object.keys(schemas)).toEqual(
        expect.arrayContaining([
          "CreatePollInput",
          "CreateDatePollInput",
          "CreateTimePollInput",
          "DateOptionInput",
          "TimeOptionInput",
          "SlotGenerator",
          "Poll",
          "PollStatus",
          "PollResponse",
          "OptionResult",
          "ErrorResponse",
        ]),
      );
      // Option shapes are unions keyed by the poll kind; both variants are
      // named components and the score description states it is opaque.
      expect(schemas.OptionResult.anyOf).toEqual([
        { $ref: "#/components/schemas/DateOptionResult" },
        { $ref: "#/components/schemas/TimeOptionResult" },
      ]);
      expect(schemas.TimeOptionResult.properties.score.description).toContain(
        "Opaque ranking value",
      );
      expect(schemas.DateOptionResult.properties.date.format).toBe("date");
      expect(schemas.Poll.properties.title.example).toBe("Team sync");
      expect(
        json.paths["/v1/polls"].post.requestBody.content["application/json"]
          .schema,
      ).toEqual({ $ref: "#/components/schemas/CreatePollInput" });
      // The request body is a union keyed by kind, and each variant's
      // options mirror the response option shapes.
      expect(schemas.CreatePollInput).toMatchObject({
        oneOf: [
          { $ref: "#/components/schemas/CreateDatePollInput" },
          { $ref: "#/components/schemas/CreateTimePollInput" },
        ],
        discriminator: { propertyName: "kind" },
      });
      expect(schemas.CreateDatePollInput.properties.options.items).toEqual({
        $ref: "#/components/schemas/DateOptionInput",
      });
      expect(schemas.CreateTimePollInput.properties.options.items).toEqual({
        $ref: "#/components/schemas/TimeOptionInput",
      });
      expect(schemas.CreateTimePollInput.properties.generators.items).toEqual({
        $ref: "#/components/schemas/SlotGenerator",
      });
      expect(schemas.SlotGenerator.properties.days.default).toEqual([
        "mon",
        "tue",
        "wed",
        "thu",
        "fri",
        "sat",
        "sun",
      ]);

      // Contextual .meta() clones keep pointing at the shared component.
      const pollStatusRef = "#/components/schemas/PollStatus";
      expect(
        schemas.GetPollResultsResponse.properties.data.properties.status,
      ).toMatchObject({
        $ref: pollStatusRef,
        description: expect.stringContaining("close automatically"),
      });
      expect(json.paths["/v1/polls"].get.parameters).toContainEqual(
        expect.objectContaining({
          name: "status",
          schema: expect.objectContaining({ $ref: pollStatusRef }),
        }),
      );

      // Every $ref must resolve, and zod's intermediate keys must not leak.
      const refs = new Set<string>();
      const leaked: string[] = [];
      JSON.stringify(json, (key, value) => {
        if (key === "$ref") refs.add(value);
        if (key === "$defs" || key === "$schema") leaked.push(key);
        if (key === "id" && typeof value === "string") leaked.push(key);
        return value;
      });
      expect(leaked).toEqual([]);
      for (const ref of refs) {
        expect(ref).toMatch(/^#\/components\/schemas\//);
        expect(schemas[ref.split("/").pop() as string]).toBeDefined();
      }
    });

    it("should document 201 for create, strict inputs and realistic ID examples", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      const json = await res.json();
      const schemas = json.components.schemas;
      const createResponses = json.paths["/v1/polls"].post.responses;

      expect(createResponses["201"]).toBeDefined();
      expect(createResponses["200"]).toBeUndefined();

      for (const variant of [
        schemas.CreateDatePollInput,
        schemas.CreateTimePollInput,
      ]) {
        expect(variant.additionalProperties).toBe(false);
        expect(variant.properties.spaceId).toBeUndefined();
        expect(variant.properties.title.maxLength).toBe(MAX_POLL_TITLE_LENGTH);

        // Input and output use the same setting names and organizer field.
        for (const key of [
          "requireEmail",
          "hideParticipants",
          "hideScores",
          "disableComments",
          "allowTentativeVotes",
        ]) {
          expect(variant.properties[key]).toBeDefined();
          expect(schemas.Poll.properties[key]).toBeDefined();
        }
      }
      expect(schemas.Poll.properties.user).toBeUndefined();
      expect(schemas.Poll.properties.organizer).toMatchObject({
        anyOf: expect.arrayContaining([
          { $ref: "#/components/schemas/PollOrganizer" },
        ]),
      });
      expect(schemas.PollOrganizer.properties.email).toBeDefined();
      expect(schemas.Poll.properties.participantCount).toBeDefined();
      expect(schemas.Poll.properties.updatedAt.format).toBe("date-time");
      expect(schemas.ListPollItem).toBeUndefined();
      expect(schemas.ListPollsResponse.properties.data.items).toEqual({
        $ref: "#/components/schemas/Poll",
      });

      // Real IDs carry no prefix: polls are 12-char nanoids, everything else a cuid.
      const nanoidExample = /^[0-9A-Za-z]{12}$/;
      const cuidExample = /^c[a-z0-9]{24}$/;
      expect(schemas.Poll.properties.id.example).toMatch(nanoidExample);
      expect(
        schemas.DeletePollResponse.properties.data.properties.id.example,
      ).toMatch(nanoidExample);
      expect(schemas.TimeOption.properties.id.example).toMatch(cuidExample);
      expect(schemas.DateOption.properties.id.example).toMatch(cuidExample);
      expect(schemas.Participant.properties.id.example).toMatch(cuidExample);
      expect(JSON.stringify(json)).not.toMatch(
        /p_123abc|opt_abc123|participant_abc123|space_abc123/,
      );
    });

    it("should serve the spec without a no-store header", async () => {
      const res = await app.request("/v1/openapi");

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBeNull();
    });

    it("should not serve a docs page (the reference lives in the docs site)", async () => {
      const res = await app.request("/v1/docs");

      expect(res.status).toBe(404);
    });
  });

  describe("Delete poll", () => {
    it("should delete a poll", async () => {
      mockDeletePoll.mockResolvedValue({ id: "test-poll-id" });

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(deletePollSuccessResponseSchema, json);
      expect(json.data.id).toBe("test-poll-id");
      expect(json.data.deleted).toBe(true);

      expect(mockDeletePoll).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
        userId: null,
      });
    });

    it("should return 404 when poll not found", async () => {
      mockDeletePoll.mockResolvedValue(null);

      const res = await app.request("/v1/polls/nonexistent-poll", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 404 when poll belongs to different space", async () => {
      mockDeletePoll.mockResolvedValue(null);

      const res = await app.request("/v1/polls/other-space-poll", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id", {
        method: "DELETE",
      });

      expect(res.status).toBe(401);
    });

    it("should return 404 when poll is already deleted", async () => {
      mockDeletePoll.mockResolvedValue(null);

      const res = await app.request("/v1/polls/deleted-poll-id", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });
  });

  describe("Get poll", () => {
    const mockPoll = {
      id: "test-poll-id",
      title: "Team sync",
      description: "Weekly team meeting",
      location: "Zoom",
      timeZone: "Europe/London",
      displayTimeZone: "Europe/London",
      floating: false,
      status: "open",
      kind: "time",
      createdAt: new Date("2025-01-10T12:00:00Z"),
      updatedAt: new Date("2025-01-12T08:30:00Z"),
      requireParticipantEmail: true,
      hideParticipants: false,
      hideScores: true,
      disableComments: false,
      allowTentativeVotes: true,
      participantCount: 5,
      user: {
        id: "user-1",
        name: "John Doe",
        email: "john@example.com",
        image: "https://example.com/avatar.jpg",
      },
      options: [
        {
          id: "opt-1",
          startTime: new Date("2025-01-15T09:00:00Z"),
          duration: 30,
        },
        {
          id: "opt-2",
          startTime: new Date("2025-01-15T10:00:00Z"),
          duration: 30,
        },
      ],
    };

    it("returns the settings in force when older code changed a never poll", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...mockPoll,
        resultsVisibility: "never",
        hideScores: false,
        hideParticipants: false,
        disableComments: false,
      });

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data).toMatchObject({
        resultsVisibility: "never",
        hideScores: true,
        hideParticipants: true,
        disableComments: false,
      });
    });

    it("should return poll data", async () => {
      mockGetPollWithOptions.mockResolvedValue(mockPoll);

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.id).toBe("test-poll-id");
      expect(json.data.title).toBe("Team sync");
      expect(json.data.description).toBe("Weekly team meeting");
      expect(json.data.location).toBe("Zoom");
      expect(json.data.timeZone).toBe("Europe/London");
      expect(json.data.status).toBe("open");
      expect(json.data.kind).toBe("time");
      expect(json.data.createdAt).toBe("2025-01-10T12:00:00.000Z");
      expect(json.data.updatedAt).toBe("2025-01-12T08:30:00.000Z");
      expect(json.data.organizer).toEqual({
        id: "user-1",
        name: "John Doe",
        email: "john@example.com",
        image: "https://example.com/avatar.jpg",
      });
      expect(json).not.toHaveProperty("data.user");
      expect(json.data.participantCount).toBe(5);
      expect(json.data.requireEmail).toBe(true);
      expect(json.data.hideParticipants).toBe(false);
      expect(json.data.hideScores).toBe(true);
      expect(json.data.disableComments).toBe(false);
      expect(json.data.options).toHaveLength(2);
      expect(json.data.options[0]).toEqual({
        id: "opt-1",
        startTime: "2025-01-15T09:00:00.000Z",
        duration: 30,
      });
      expect(json.data.adminUrl).toBe("https://example.com/polls/test-poll-id");
      expect(json.data.inviteUrl).toBe(
        "https://example.com/invite/test-poll-id",
      );

      expect(mockGetPollWithOptions).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
      });
    });

    it("should return calendar dates instead of datetimes for date polls", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...mockPoll,
        timeZone: null,
        kind: "date",
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T00:00:00.000Z"),
            duration: 0,
          },
          {
            id: "opt-2",
            startTime: new Date("2025-01-16T00:00:00.000Z"),
            duration: 0,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.kind).toBe("date");
      expect(json.data.options).toEqual([
        { id: "opt-1", date: "2025-01-15" },
        { id: "opt-2", date: "2025-01-16" },
      ]);
    });

    it("should return a null organizer when the organizer account is gone", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...mockPoll,
        user: null,
      });

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.organizer).toBeNull();
    });

    it("should return 404 when poll not found", async () => {
      mockGetPollWithOptions.mockResolvedValue(null);

      const res = await app.request("/v1/polls/nonexistent-poll", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 404 when poll belongs to different space", async () => {
      mockGetPollWithOptions.mockResolvedValue(null);

      const res = await app.request("/v1/polls/other-space-poll", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
      });

      expect(res.status).toBe(401);
    });
  });

  describe("List polls", () => {
    const mockListedPoll = {
      id: "test-poll-id",
      title: "Team sync",
      description: "Weekly team meeting",
      location: "Zoom",
      timeZone: "Europe/London",
      displayTimeZone: "Europe/London",
      floating: false,
      status: "open",
      kind: "time",
      createdAt: new Date("2025-01-10T12:00:00Z"),
      updatedAt: new Date("2025-01-10T12:00:00Z"),
      requireParticipantEmail: false,
      hideParticipants: false,
      hideScores: false,
      disableComments: true,
      allowTentativeVotes: true,
      user: {
        id: "user-1",
        name: "John Doe",
        email: "john@example.com",
        image: null,
      },
      options: [
        {
          id: "opt-1",
          startTime: new Date("2025-01-15T09:00:00Z"),
          duration: 30,
        },
      ],
      participantCount: 3,
    };

    it("should return a list of polls", async () => {
      mockListPolls.mockResolvedValue({
        polls: [mockListedPoll],
        nextCursor: null,
      });

      const res = await app.request("/v1/polls", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(listPollsSuccessResponseSchema, json);

      expect(json.data).toHaveLength(1);
      expect(json.data[0].id).toBe("test-poll-id");
      expect(json.data[0].title).toBe("Team sync");
      expect(json.data[0].status).toBe("open");
      expect(json.data[0].participantCount).toBe(3);
      expect(json.data[0].updatedAt).toBe("2025-01-10T12:00:00.000Z");
      expect(json.data[0].organizer.email).toBe("john@example.com");
      expect(json.data[0].kind).toBe("time");
      expect(json.data[0].createdAt).toBe("2025-01-10T12:00:00.000Z");
      expect(json.data[0].options).toEqual([
        {
          id: "opt-1",
          startTime: "2025-01-15T09:00:00.000Z",
          duration: 30,
        },
      ]);
      expect(json.data[0].adminUrl).toBe(
        "https://example.com/polls/test-poll-id",
      );
      expect(json.data[0].inviteUrl).toBe(
        "https://example.com/invite/test-poll-id",
      );
      expect(json.nextCursor).toBeNull();

      expect(mockListPolls).toHaveBeenCalledWith({
        spaceId: "test-space-id",
        status: undefined,
        cursor: undefined,
        limit: 20,
      });
    });

    it("should return calendar dates for date polls in the list", async () => {
      mockListPolls.mockResolvedValue({
        polls: [
          {
            ...mockListedPoll,
            timeZone: null,
            kind: "date",
            options: [
              {
                id: "opt-1",
                startTime: new Date("2025-01-15T00:00:00.000Z"),
                duration: 0,
              },
            ],
          },
        ],
        nextCursor: null,
      });

      const res = await app.request("/v1/polls", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(listPollsSuccessResponseSchema, json);
      expect(json.data[0].kind).toBe("date");
      expect(json.data[0].options).toEqual([
        { id: "opt-1", date: "2025-01-15" },
      ]);
    });

    it("should return an empty list when the space has no polls", async () => {
      mockListPolls.mockResolvedValue({
        polls: [],
        nextCursor: null,
      });

      const res = await app.request("/v1/polls", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(listPollsSuccessResponseSchema, json);
      expect(json.data).toEqual([]);
      expect(json.nextCursor).toBeNull();
    });

    it("should pass the status filter to the query", async () => {
      mockListPolls.mockResolvedValue({
        polls: [],
        nextCursor: null,
      });

      const res = await app.request("/v1/polls?status=open", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      expect(mockListPolls).toHaveBeenCalledWith(
        expect.objectContaining({
          spaceId: "test-space-id",
          status: "open",
        }),
      );
    });

    it("should return 400 for an invalid status", async () => {
      const res = await app.request("/v1/polls?status=finalized", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(400);
      expect(mockListPolls).not.toHaveBeenCalled();
    });

    it("should pass cursor and limit to the query and return nextCursor", async () => {
      mockListPolls.mockResolvedValue({
        polls: [mockListedPoll],
        nextCursor: "test-poll-id",
      });

      const res = await app.request("/v1/polls?cursor=prev-poll-id&limit=1", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(listPollsSuccessResponseSchema, json);
      expect(json.nextCursor).toBe("test-poll-id");

      expect(mockListPolls).toHaveBeenCalledWith(
        expect.objectContaining({
          cursor: "prev-poll-id",
          limit: 1,
        }),
      );
    });

    it("should return 400 when limit exceeds the maximum", async () => {
      const res = await app.request("/v1/polls?limit=101", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(400);
      expect(mockListPolls).not.toHaveBeenCalled();
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls", {
        method: "GET",
      });

      expect(res.status).toBe(401);
    });
  });

  describe("Get poll results", () => {
    it("should return aggregated vote results", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        status: "open",
        participantCount: 5,
        highScore: 4003,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 3 },
              { type: "ifNeedBe", count: 1 },
              { type: "no", count: 1 },
            ],
            score: 4003,
            isTopChoice: true,
          },
          {
            id: "opt-2",
            startTime: new Date("2025-01-15T10:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 1 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 2 },
            ],
            score: 1001,
            isTopChoice: false,
          },
          {
            id: "opt-3",
            startTime: new Date("2025-01-15T11:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 0 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 0,
            isTopChoice: false,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollResultsSuccessResponseSchema, json);

      expect(json.data.pollId).toBe("test-poll-id");
      expect(json.data.status).toBe("open");
      expect(json.data.participantCount).toBe(5);
      expect(json.data.highScore).toBe(4003);
      expect(json.data.kind).toBe("time");
      expect(json.data.options).toHaveLength(3);
      expect(json.data.options[0]).toEqual({
        id: "opt-1",
        startTime: "2025-01-15T09:00:00.000Z",
        duration: 30,
        votes: [
          { type: "yes", count: 3 },
          { type: "ifNeedBe", count: 1 },
          { type: "no", count: 1 },
        ],
        score: 4003,
        isTopChoice: true,
      });
      // Every vote type is present even when nobody chose it.
      expect(json.data.options[2].votes).toEqual([
        { type: "yes", count: 0 },
        { type: "ifNeedBe", count: 0 },
        { type: "no", count: 0 },
      ]);

      expect(mockGetPollResults).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
      });
    });

    it("should return calendar dates for date poll results", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "date",
        status: "open",
        participantCount: 2,
        highScore: 2002,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T00:00:00.000Z"),
            duration: 0,
            votes: [
              { type: "yes", count: 2 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 2002,
            isTopChoice: true,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollResultsSuccessResponseSchema, json);
      expect(json.data.kind).toBe("date");
      expect(json.data.options[0]).toEqual({
        id: "opt-1",
        date: "2025-01-15",
        votes: [
          { type: "yes", count: 2 },
          { type: "ifNeedBe", count: 0 },
          { type: "no", count: 0 },
        ],
        score: 2002,
        isTopChoice: true,
      });
    });

    it("should return the poll status for closed polls", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        status: "closed",
        participantCount: 1,
        highScore: 1001,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 1 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 1001,
            isTopChoice: true,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollResultsSuccessResponseSchema, json);
      expect(json.data.status).toBe("closed");
    });

    it("should handle ties for top choice", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        status: "open",
        participantCount: 2,
        highScore: 2002,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 2 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 2002,
            isTopChoice: true,
          },
          {
            id: "opt-2",
            startTime: new Date("2025-01-15T10:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 2 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 2002,
            isTopChoice: true,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();

      // Both options have score 2002, both should be top choice
      expect(json.data.options[0].isTopChoice).toBe(true);
      expect(json.data.options[1].isTopChoice).toBe(true);
      expect(json.data.highScore).toBe(2002);
    });

    it("should prioritize total availability over yes votes", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        status: "open",
        participantCount: 5,
        highScore: 5003,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 4 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 4004,
            isTopChoice: false,
          },
          {
            id: "opt-2",
            startTime: new Date("2025-01-15T10:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 3 },
              { type: "ifNeedBe", count: 2 },
              { type: "no", count: 0 },
            ],
            score: 5003,
            isTopChoice: true,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();

      // 5 available (5003) beats 4 available (4004) even though opt-1 has more yes votes
      expect(json.data.options[0].score).toBe(4004);
      expect(json.data.options[0].isTopChoice).toBe(false);
      expect(json.data.options[1].score).toBe(5003);
      expect(json.data.options[1].isTopChoice).toBe(true);
    });

    it("should use yes votes as tiebreaker when availability is equal", async () => {
      mockGetPollResults.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        status: "open",
        participantCount: 4,
        highScore: 4004,
        options: [
          {
            id: "opt-1",
            startTime: new Date("2025-01-15T09:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 3 },
              { type: "ifNeedBe", count: 1 },
              { type: "no", count: 0 },
            ],
            score: 4003,
            isTopChoice: false,
          },
          {
            id: "opt-2",
            startTime: new Date("2025-01-15T10:00:00Z"),
            duration: 30,
            votes: [
              { type: "yes", count: 4 },
              { type: "ifNeedBe", count: 0 },
              { type: "no", count: 0 },
            ],
            score: 4004,
            isTopChoice: true,
          },
        ],
      });

      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();

      // Same availability (4), but opt-2 has more yes votes
      expect(json.data.options[0].score).toBe(4003);
      expect(json.data.options[0].isTopChoice).toBe(false);
      expect(json.data.options[1].score).toBe(4004);
      expect(json.data.options[1].isTopChoice).toBe(true);
    });

    it("should return 404 when poll not found", async () => {
      mockGetPollResults.mockResolvedValue(null);

      const res = await app.request("/v1/polls/nonexistent-poll/results", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id/results", {
        method: "GET",
      });

      expect(res.status).toBe(401);
    });
  });

  describe("Rate limiting", () => {
    // The rate limiter is keyed per space. Use a dedicated space id here so
    // the requests below don't count against (or get counted by) other tests.
    const rateLimitSpaceId = "rate-limit-space-id";

    beforeEach(() => {
      vi.mocked(prisma.spaceApiKey.findMany).mockResolvedValue([
        {
          ...mockApiKey,
          hashedKey: hashApiKey(testApiKey),
          spaceId: rateLimitSpaceId,
          lastUsedAt: new Date(),
        },
      ]);
    });

    it("should include standard RateLimit headers on successful responses", async () => {
      mockGetPollWithOptions.mockResolvedValue(null);

      const res = await app.request("/v1/polls/some-poll", {
        method: "GET",
        headers: { Authorization: `Bearer ${testApiKey}` },
      });

      expect(res.headers.get("RateLimit-Limit")).toBe(
        String(RATE_LIMIT_PER_MINUTE),
      );
      expect(res.headers.get("RateLimit-Remaining")).not.toBeNull();
    });

    it("should return 429 with RATE_LIMIT_EXCEEDED once the per-space limit is exceeded", async () => {
      mockGetPollWithOptions.mockResolvedValue(null);

      const request = () =>
        app.request("/v1/polls/some-poll", {
          method: "GET",
          headers: { Authorization: `Bearer ${testApiKey}` },
        });

      // The limit is RATE_LIMIT_PER_MINUTE requests/minute per space; one more trips it.
      let limited: Response | undefined;
      for (let i = 0; i < RATE_LIMIT_PER_MINUTE + 1; i++) {
        const res = await request();
        if (res.status === 429) {
          limited = res;
          break;
        }
      }

      expect(limited).toBeDefined();
      expect(limited?.status).toBe(429);
      expect(limited?.headers.get("Retry-After")).not.toBeNull();

      const json = await limited?.json();
      expect(json.error.code).toBe("RATE_LIMIT_EXCEEDED");
    });
  });

  describe("Caching", () => {
    it("should mark every key-scoped response no-store", async () => {
      mockGetPollParticipants.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        participants: [],
      });
      mockListPolls.mockResolvedValue({ polls: [], nextCursor: null });

      const responses = await Promise.all([
        app.request("/v1/polls/test-poll-id/participants", {
          headers: { Authorization: `Bearer ${testApiKey}` },
        }),
        app.request("/v1/polls", {
          headers: { Authorization: `Bearer ${testApiKey}` },
        }),
        app.request("/v1/polls/test-poll-id"),
      ]);

      for (const res of responses) {
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      }
    });
  });

  describe("List poll participants", () => {
    const participants = [
      {
        id: "participant-1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: new Date("2025-01-10T10:00:00Z"),
        token: "alice-token",
        votes: [
          {
            type: "yes",
            option: {
              startTime: new Date("2025-01-15T09:00:00Z"),
              duration: 30,
            },
          },
          {
            type: "ifNeedBe",
            option: {
              startTime: new Date("2025-01-16T09:00:00Z"),
              duration: 30,
            },
          },
          {
            type: "no",
            option: {
              startTime: new Date("2025-01-17T09:00:00Z"),
              duration: 30,
            },
          },
        ],
      },
      {
        id: "participant-2",
        name: "Bob",
        email: null,
        createdAt: new Date("2025-01-10T11:00:00Z"),
        token: "bob-token",
        votes: [],
      },
    ];
    const aliceAvailability = [
      {
        start: "2025-01-15T09:00:00.000Z",
        end: "2025-01-15T09:30:00.000Z",
        allDay: false,
        modifiers: [],
      },
      {
        start: "2025-01-16T09:00:00.000Z",
        end: "2025-01-16T09:30:00.000Z",
        allDay: false,
        modifiers: ["ifNeedBe"],
      },
    ];

    it("should return participants in the list shape", async () => {
      mockGetPollParticipants.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        participants,
      });

      const res = await app.request("/v1/polls/test-poll-id/participants", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollParticipantsSuccessResponseSchema, json);

      expect(json.data).toHaveLength(2);
      expect(json.data[0]).toEqual({
        id: "participant-1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: "2025-01-10T10:00:00.000Z",
        editUrl: "https://example.com/invite/test-poll-id?token=alice-token",
        availability: aliceAvailability,
      });
      expect(json.data[1].availability).toEqual([]);
      expect(json.data[1].email).toBeNull();
      expect(json).not.toHaveProperty("nextCursor");

      expect(mockGetPollParticipants).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
      });
    });

    it("should return every participant and ignore pagination query parameters", async () => {
      mockGetPollParticipants.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        participants,
      });

      const res = await app.request(
        "/v1/polls/test-poll-id/participants?cursor=participant-1&limit=1",
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${testApiKey}`,
          },
        },
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollParticipantsSuccessResponseSchema, json);
      expect(json.data.map((p: { id: string }) => p.id)).toEqual([
        "participant-1",
        "participant-2",
      ]);

      expect(mockGetPollParticipants).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
      });
    });

    it("should return empty array when no participants", async () => {
      mockGetPollParticipants.mockResolvedValue({
        pollId: "test-poll-id",
        kind: "time",
        participants: [],
      });

      const res = await app.request("/v1/polls/test-poll-id/participants", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(200);
      const json = await res.json();

      expect(json.data).toEqual([]);
    });

    it("should return 404 when poll not found", async () => {
      mockGetPollParticipants.mockResolvedValue(null);

      const res = await app.request("/v1/polls/nonexistent-poll/participants", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
        },
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id/participants", {
        method: "GET",
      });

      expect(res.status).toBe(401);
    });
  });

  describe("Get poll participant", () => {
    const participant = {
      id: "participant-1",
      name: "Alice",
      email: "alice@example.com",
      createdAt: new Date("2025-01-10T10:00:00Z"),
      token: "alice-token",
      votes: [
        {
          type: "yes",
          option: { startTime: new Date("2025-01-15T00:00:00Z"), duration: 0 },
        },
      ],
    };
    const authed = { Authorization: `Bearer ${testApiKey}` };

    it("should return the participant with their availability", async () => {
      mockGetPollParticipant.mockResolvedValue({
        poll: { id: "test-poll-id", kind: "date" },
        participant,
      });

      const res = await app.request(
        "/v1/polls/test-poll-id/participants/participant-1",
        { method: "GET", headers: authed },
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollParticipantSuccessResponseSchema, json);
      expect(json.data).toEqual({
        id: "participant-1",
        name: "Alice",
        email: "alice@example.com",
        createdAt: "2025-01-10T10:00:00.000Z",
        editUrl: "https://example.com/invite/test-poll-id?token=alice-token",
        availability: [
          {
            start: "2025-01-15T00:00:00.000Z",
            end: "2025-01-16T00:00:00.000Z",
            allDay: true,
            modifiers: [],
          },
        ],
      });
      expect(mockGetPollParticipant).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        participantId: "participant-1",
        spaceId: "test-space-id",
      });
    });

    it("should return POLL_NOT_FOUND when the poll is missing", async () => {
      mockGetPollParticipant.mockResolvedValue({
        poll: null,
        participant: null,
      });

      const res = await app.request(
        "/v1/polls/nonexistent-poll/participants/participant-1",
        { method: "GET", headers: authed },
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("POLL_NOT_FOUND");
    });

    it("should return PARTICIPANT_NOT_FOUND when the poll exists but the participant does not", async () => {
      mockGetPollParticipant.mockResolvedValue({
        poll: { id: "test-poll-id", kind: "time" },
        participant: null,
      });

      const res = await app.request(
        "/v1/polls/test-poll-id/participants/nonexistent",
        { method: "GET", headers: authed },
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("PARTICIPANT_NOT_FOUND");
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request(
        "/v1/polls/test-poll-id/participants/participant-1",
        { method: "GET" },
      );

      expect(res.status).toBe(401);
    });
  });

  describe("Create poll invite", () => {
    const authed = {
      Authorization: `Bearer ${testApiKey}`,
      "Content-Type": "application/json",
    };
    const createInvite = (body: unknown) =>
      app.request("/v1/polls/test-poll-id/invites", {
        method: "POST",
        headers: authed,
        body: JSON.stringify(body),
      });

    beforeEach(() => {
      mockSendPollInvite.mockImplementation(
        async ({ email, name }: { email: string; name: string | null }) => ({
          ok: true,
          invite: {
            id: "invite-1",
            email,
            name,
            inviteUrl: "https://example.com/invite/test-poll-id?token=t0k3n",
            createdAt: new Date("2025-01-10T12:00:00Z"),
          },
        }),
      );
    });

    it("should create an invite with a name, scoped to the key's space and sent as the owner", async () => {
      const res = await createInvite({
        email: "  Alex@Example.com ",
        name: "  Alex Kim ",
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expectMatchesContract(createPollInviteSuccessResponseSchema, json);
      expect(json.data).toEqual({
        id: "invite-1",
        pollId: "test-poll-id",
        email: "alex@example.com",
        name: "Alex Kim",
        inviteUrl: "https://example.com/invite/test-poll-id?token=t0k3n",
        createdAt: "2025-01-10T12:00:00.000Z",
      });
      expect(mockSendPollInvite).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
        userId: "test-user-id",
        email: "alex@example.com",
        name: "Alex Kim",
      });
    });

    it("should treat a missing or blank name as no name", async () => {
      for (const body of [
        { email: "alex@example.com" },
        { email: "alex@example.com", name: "   " },
      ]) {
        const res = await createInvite(body);
        expect(res.status).toBe(201);
        expect((await res.json()).data.name).toBeNull();
      }
      expect(mockSendPollInvite).toHaveBeenCalledTimes(2);
      for (const [args] of mockSendPollInvite.mock.calls) {
        expect(args.name).toBeNull();
      }
    });

    it.each([
      ["an invalid email", { email: "not-an-email" }],
      [
        "a name over 100 characters",
        { email: "a@example.com", name: "x".repeat(101) },
      ],
      ["an unknown field", { email: "a@example.com", nickname: "Al" }],
    ])("should reject %s", async (_label, body) => {
      const res = await createInvite(body);
      await expectErrorEnvelope(res, { status: 400, code: "VALIDATION_ERROR" });
      expect(mockSendPollInvite).not.toHaveBeenCalled();
    });

    it.each([
      ["notFound", 404, "POLL_NOT_FOUND"],
      ["pollClosed", 409, "POLL_NOT_OPEN"],
      ["paymentRequired", 403, "SPACE_NOT_PRO"],
      ["alreadyInvited", 409, "ALREADY_INVITED"],
      ["alreadyResponded", 409, "ALREADY_RESPONDED"],
      ["dailyLimit", 429, "INVITE_LIMIT_EXCEEDED"],
      ["freeLimit", 429, "INVITE_LIMIT_EXCEEDED"],
      ["sendFailed", 502, "INVITE_EMAIL_FAILED"],
      ["sendFailedInviteKept", 502, "INVITE_EMAIL_FAILED_INVITE_KEPT"],
    ])("should map %s to %i %s", async (reason, status, code) => {
      mockSendPollInvite.mockResolvedValue({ ok: false, reason });
      const res = await createInvite({ email: "alex@example.com" });
      await expectErrorEnvelope(res, { status, code });
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alex@example.com" }),
      });

      expect(res.status).toBe(401);
      expect(mockSendPollInvite).not.toHaveBeenCalled();
    });
  });

  describe("List poll invites", () => {
    const listInvites = (headers?: Record<string, string>) =>
      app.request("/v1/polls/test-poll-id/invites", {
        method: "GET",
        headers,
      });
    const authed = { Authorization: `Bearer ${testApiKey}` };

    it("should return pending and answered invites, scoped to the key's space", async () => {
      mockGetPollInvites.mockResolvedValue({
        pollId: "test-poll-id",
        invites: [
          {
            id: "invite-1",
            email: "alex@example.com",
            name: "Alex Kim",
            token: "alex-token",
            openedAt: new Date("2025-01-11T08:15:00Z"),
            participantId: "participant-1",
            createdAt: new Date("2025-01-10T12:00:00Z"),
          },
          {
            id: "invite-2",
            email: "sam@example.com",
            name: null,
            token: "sam-token",
            openedAt: null,
            participantId: null,
            createdAt: new Date("2025-01-10T13:00:00Z"),
          },
        ],
      });

      const res = await listInvites(authed);

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(getPollInvitesSuccessResponseSchema, json);
      expect(json).toEqual({
        data: [
          {
            id: "invite-1",
            pollId: "test-poll-id",
            email: "alex@example.com",
            name: "Alex Kim",
            inviteUrl:
              "https://example.com/invite/test-poll-id?token=alex-token",
            createdAt: "2025-01-10T12:00:00.000Z",
            openedAt: "2025-01-11T08:15:00.000Z",
            participantId: "participant-1",
          },
          {
            id: "invite-2",
            pollId: "test-poll-id",
            email: "sam@example.com",
            name: null,
            inviteUrl:
              "https://example.com/invite/test-poll-id?token=sam-token",
            createdAt: "2025-01-10T13:00:00.000Z",
            openedAt: null,
            participantId: null,
          },
        ],
      });
      expect(mockGetPollInvites).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        spaceId: "test-space-id",
      });
    });

    it("should return an empty array when nobody has been invited", async () => {
      mockGetPollInvites.mockResolvedValue({
        pollId: "test-poll-id",
        invites: [],
      });

      const res = await listInvites(authed);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ data: [] });
    });

    it("should return 404 when the poll is not in the space", async () => {
      mockGetPollInvites.mockResolvedValue(null);

      await expectErrorEnvelope(await listInvites(authed), {
        status: 404,
        code: "POLL_NOT_FOUND",
      });
    });

    it("should return 401 without authorization", async () => {
      const res = await listInvites();

      expect(res.status).toBe(401);
      expect(mockGetPollInvites).not.toHaveBeenCalled();
    });
  });

  describe("Update poll", () => {
    const londonPoll = {
      ...timePollResult,
      timeZone: "Europe/London",
      displayTimeZone: null,
      floating: false,
      resultsVisibility: "always",
    };
    const datePoll = {
      ...londonPoll,
      kind: "date",
      timeZone: null,
      options: [
        { id: "opt-1", startTime: new Date("2027-03-01"), duration: 0 },
      ],
    };

    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/v1/polls/test-poll-id${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${testApiKey}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const update = (body: unknown) => send("PATCH", "", body);
    const addOptions = (options: unknown) =>
      send("POST", "/options", { options });
    const removeOption = () => send("DELETE", "/options/opt-1");

    beforeEach(() => {
      mockGetPollWithOptions.mockReset().mockResolvedValue(londonPoll);
      mockUpdatePoll
        .mockReset()
        .mockReturnValue(Effect.succeed({ ok: true, poll: {} }));
    });

    it("scopes the edit to the key's space and returns the saved poll", async () => {
      mockGetPollWithOptions
        .mockResolvedValueOnce(londonPoll)
        .mockResolvedValueOnce({ ...londonPoll, title: "Renamed" });

      const res = await update({
        title: "Renamed",
        description: null,
        requireEmail: true,
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(pollResponseSchema, json);
      expect(json.data.title).toBe("Renamed");
      const [args] = mockUpdatePoll.mock.calls[0];
      expect(args).toMatchObject({
        userId: null,
        input: {
          pollId: "test-poll-id",
          title: "Renamed",
          description: null,
          requireParticipantEmail: true,
        },
        space: { id: "test-space-id" },
      });
      // Undefined leaves the value alone; null would clear it.
      expect(args.input.location).toBeUndefined();
      expect(args.input.timeZone).toBeUndefined();
      expect(args.input.optionsToDelete).toBeUndefined();
    });

    it("reads times without an offset in the zone the locked poll has", async () => {
      const res = await addOptions([
        { startTime: "2027-07-01T09:00:00", duration: 60 },
        { startTime: "2027-07-01T09:00:00Z", duration: 60 },
      ]);

      expect(res.status).toBe(201);
      expectMatchesContract(pollResponseSchema, await res.json());
      expect(mockUpdatePoll).toHaveBeenCalledExactlyOnceWith({
        userId: null,
        input: { pollId: "test-poll-id" },
        space: {
          id: "test-space-id",
          readOptionsToAdd: expect.any(Function),
        },
      });
      const { readOptionsToAdd } = mockUpdatePoll.mock.calls[0][0].space;
      expect(readOptionsToAdd(londonPoll).options).toEqual([
        { startTime: new Date("2027-07-01T08:00:00Z"), duration: 60 },
        { startTime: new Date("2027-07-01T09:00:00Z"), duration: 60 },
      ]);
      expect(
        readOptionsToAdd({ ...londonPoll, timeZone: "America/New_York" })
          .options[0].startTime,
      ).toEqual(new Date("2027-07-01T13:00:00Z"));
    });

    it("adds days to a date poll", async () => {
      mockGetPollWithOptions.mockResolvedValue(datePoll);

      const res = await addOptions([{ date: "2027-03-02" }]);

      expect(res.status).toBe(201);
      expect(
        mockUpdatePoll.mock.calls[0][0].space.readOptionsToAdd(datePoll),
      ).toEqual({
        ok: true,
        options: [{ startTime: new Date("2027-03-02T00:00:00Z"), duration: 0 }],
      });
    });

    it("removes one option", async () => {
      const res = await removeOption();

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(deletePollOptionSuccessResponseSchema, json);
      expect(json.data).toEqual({ id: "opt-1", deleted: true });
      expect(mockUpdatePoll).toHaveBeenCalledExactlyOnceWith({
        userId: null,
        input: { pollId: "test-poll-id", optionsToDelete: ["opt-1"] },
        space: { id: "test-space-id" },
      });
    });

    it.each([
      ["an empty body", londonPoll, {}],
      ["an unknown field", londonPoll, { kind: "date" }],
      ["a null title", londonPoll, { title: null }],
      [
        "options",
        londonPoll,
        { options: [{ startTime: "2027-07-01T09:00:00", duration: 60 }] },
      ],
    ])("rejects %s", async (_name, poll, body) => {
      mockGetPollWithOptions.mockResolvedValue(poll);
      await expectErrorEnvelope(await update(body), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(mockUpdatePoll).not.toHaveBeenCalled();
    });

    it.each([
      ["no options", []],
      ["a time without a duration", [{ startTime: "2027-07-01T09:00:00" }]],
    ])("rejects adding %s", async (_name, options) => {
      await expectErrorEnvelope(await addOptions(options), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(mockUpdatePoll).not.toHaveBeenCalled();
    });

    it.each([
      [
        "a day on a time poll",
        londonPoll,
        [{ date: "2027-03-02" }],
        "This is a time poll",
      ],
      [
        "a time on a date poll",
        datePoll,
        [{ startTime: "2027-07-01T09:00:00", duration: 60 }],
        "This is a date poll",
      ],
      [
        "an instant on a floating poll",
        { ...londonPoll, timeZone: null, floating: true },
        [{ startTime: "2027-07-01T09:00:00Z", duration: 60 }],
        "without an offset",
      ],
    ])("rejects adding %s", async (_name, poll, options, reason) => {
      mockUpdatePoll.mockImplementation(({ space }) => {
        const read = space.readOptionsToAdd(poll);
        return read.ok
          ? Effect.succeed({ ok: true, poll: {} })
          : Effect.fail({
              _tag: "InvalidPollOptionsError",
              message: read.message,
            });
      });

      const res = await addOptions(options);

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe("VALIDATION_ERROR");
      expect(json.error.message).toContain(reason);
    });

    it("returns 404 when the poll is not in the space", async () => {
      mockGetPollWithOptions.mockResolvedValue(null);
      for (const res of [
        await update({ title: "Renamed" }),
        await addOptions([{ date: "2027-03-02" }]),
        await removeOption(),
      ]) {
        await expectErrorEnvelope(res, {
          status: 404,
          code: "POLL_NOT_FOUND",
        });
      }
      expect(mockUpdatePoll).not.toHaveBeenCalled();
    });

    it("refuses to change a scheduled poll", async () => {
      mockGetPollWithOptions.mockResolvedValue({
        ...londonPoll,
        status: "scheduled",
      });
      for (const res of [
        await update({ title: "Renamed" }),
        await addOptions([{ startTime: "2027-07-01T09:00:00", duration: 60 }]),
        await removeOption(),
      ]) {
        await expectErrorEnvelope(res, {
          status: 409,
          code: "POLL_ALREADY_SCHEDULED",
        });
      }
      expect(mockUpdatePoll).not.toHaveBeenCalled();
    });

    it.each([
      ["POLL_SCHEDULED", 409, "POLL_ALREADY_SCHEDULED"],
      ["TENTATIVE_VOTES_IN_USE", 409, "TENTATIVE_VOTES_IN_USE"],
    ])("maps the %s refusal", async (refusal, status, code) => {
      mockUpdatePoll.mockReturnValue(
        Effect.succeed({ ok: false, error: { code: refusal } }),
      );
      await expectErrorEnvelope(await update({ title: "Renamed" }), {
        status,
        code,
      });
    });

    it("maps a display zone the poll can't have", async () => {
      mockUpdatePoll.mockReturnValue(
        Effect.fail({ _tag: "DisplayTimeZoneNotSupportedError" }),
      );
      await expectErrorEnvelope(
        await update({ displayTimeZone: "Europe/London" }),
        { status: 400, code: "VALIDATION_ERROR" },
      );
    });

    it("maps the refusals of an option change", async () => {
      mockUpdatePoll.mockReturnValue(
        Effect.fail({ _tag: "TooManyPollOptionsError" }),
      );
      await expectErrorEnvelope(
        await addOptions([{ startTime: "2027-07-01T09:00:00", duration: 60 }]),
        { status: 400, code: "TOO_MANY_OPTIONS" },
      );

      mockUpdatePoll.mockReturnValue(
        Effect.fail({ _tag: "PollOptionNotFoundError" }),
      );
      await expectErrorEnvelope(await removeOption(), {
        status: 404,
        code: "OPTION_NOT_FOUND",
      });

      mockUpdatePoll.mockReturnValue(
        Effect.succeed({ ok: false, error: { code: "NO_OPTIONS" } }),
      );
      await expectErrorEnvelope(await removeOption(), {
        status: 409,
        code: "NO_OPTIONS_LEFT",
      });
    });

    it("rejects flagged content", async () => {
      vi.mocked(moderateContent).mockReturnValueOnce(
        Effect.succeed({ verdict: "flagged" as const, reason: "spam" }),
      );
      await expectErrorEnvelope(await update({ title: "Spam" }), {
        status: 400,
        code: "INAPPROPRIATE_CONTENT",
      });
      expect(mockUpdatePoll).not.toHaveBeenCalled();
    });

    it("checks the organizer's connection only when the provider changes", async () => {
      mockGetAvailableConferencingProviders.mockReturnValue(["zoom"]);
      onTestFinished(() => {
        mockGetAvailableConferencingProviders.mockReturnValue([]);
      });
      await expectErrorEnvelope(
        await update({ conferencing: { provider: "zoom" } }),
        { status: 400, code: "CONFERENCING_NOT_CONNECTED" },
      );

      mockGetPollWithOptions.mockResolvedValue({
        ...londonPoll,
        conferencing: { provider: "zoom" },
      });
      const res = await update({ conferencing: { provider: "zoom" } });
      expect(res.status).toBe(200);
    });

    it.each([
      ["PATCH", ""],
      ["POST", "/options"],
      ["DELETE", "/options/opt-1"],
    ])("returns 401 without authorization: %s %s", async (method, path) => {
      const res = await app.request(`/v1/polls/test-poll-id${path}`, {
        method,
      });
      expect(res.status).toBe(401);
    });
  });

  describe("Schedule poll", () => {
    const schedule = (body: unknown) =>
      app.request("/v1/polls/test-poll-id/schedule", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${testApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

    beforeEach(() => {
      mockSchedulePoll.mockResolvedValue({
        ok: true,
        scheduledEvent: {
          id: "event-1",
          start: new Date("2025-01-15T09:00:00Z"),
          end: new Date("2025-01-15T09:30:00Z"),
          allDay: false,
          timeZone: "Europe/London",
        },
        notifyParticipantIds: [],
        skippedNotifications: 0,
        participantCount: 2,
      });
    });

    it("should notify nobody by default, scoped to the key's space and scheduled as the owner", async () => {
      const res = await schedule({ optionId: "option-1" });

      expect(res.status).toBe(200);
      const json = await res.json();
      expectMatchesContract(schedulePollSuccessResponseSchema, json);
      expect(json.data).toEqual({
        pollId: "test-poll-id",
        optionId: "option-1",
        status: "scheduled",
        notifyParticipantIds: [],
      });
      expect(mockSchedulePoll).toHaveBeenCalledWith({
        pollId: "test-poll-id",
        optionId: "option-1",
        userId: "test-user-id",
        spaceId: "test-space-id",
        notify: { mode: "none" },
        notifyOrganizer: true,
        source: "api",
      });
    });

    it("should skip the organizer email when notifyOrganizer is false", async () => {
      const res = await schedule({
        optionId: "option-1",
        notifyOrganizer: false,
      });

      expect(res.status).toBe(200);
      expect(mockSchedulePoll.mock.calls[0]?.[0].notifyOrganizer).toBe(false);
    });

    it("should accept notifyOrganizer with selected participants", async () => {
      const res = await schedule({
        optionId: "option-1",
        notify: "selected",
        notifyParticipantIds: ["p1"],
        notifyOrganizer: false,
      });

      expect(res.status).toBe(200);
      expect(mockSchedulePoll.mock.calls[0]?.[0]).toMatchObject({
        notify: { mode: "selected", participantIds: ["p1"] },
        notifyOrganizer: false,
      });
    });

    it("should pass notify all through", async () => {
      mockSchedulePoll.mockResolvedValue({
        ok: true,
        scheduledEvent: {
          id: "event-1",
          start: new Date("2025-01-15T00:00:00Z"),
          end: new Date("2025-01-16T00:00:00Z"),
          allDay: true,
          timeZone: null,
        },
        notifyParticipantIds: ["p1", "p2"],
        skippedNotifications: 1,
        participantCount: 2,
      });

      const res = await schedule({ optionId: "option-1", notify: "all" });

      expect(res.status).toBe(200);
      expect((await res.json()).data.notifyParticipantIds).toEqual([
        "p1",
        "p2",
      ]);
      expect(mockSchedulePoll.mock.calls[0]?.[0].notify).toEqual({
        mode: "all",
      });
    });

    it("should pass the selected participants through", async () => {
      await schedule({
        optionId: "option-1",
        notify: "selected",
        notifyParticipantIds: ["p1"],
      });

      expect(mockSchedulePoll.mock.calls[0]?.[0].notify).toEqual({
        mode: "selected",
        participantIds: ["p1"],
      });
    });

    it.each([
      ["a missing optionId", {}],
      ["selected without ids", { optionId: "o", notify: "selected" }],
      [
        "selected with an empty list",
        { optionId: "o", notify: "selected", notifyParticipantIds: [] },
      ],
      [
        "ids without selected",
        { optionId: "o", notify: "all", notifyParticipantIds: ["p1"] },
      ],
      [
        "ids with the default mode",
        { optionId: "o", notifyParticipantIds: ["p1"] },
      ],
      ["an unknown mode", { optionId: "o", notify: "everyone" }],
      ["an unknown field", { optionId: "o", notifyAll: true }],
      [
        "a non-boolean notifyOrganizer",
        { optionId: "o", notifyOrganizer: "no" },
      ],
    ])("should reject %s", async (_label, body) => {
      const res = await schedule(body);
      await expectErrorEnvelope(res, { status: 400, code: "VALIDATION_ERROR" });
      expect(mockSchedulePoll).not.toHaveBeenCalled();
    });

    it("should name the missing field when selected has no ids", async () => {
      const res = await schedule({ optionId: "o", notify: "selected" });
      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("notifyParticipantIds");
    });

    it.each([
      ["notFound", 404, "POLL_NOT_FOUND"],
      ["optionNotFound", 400, "OPTION_NOT_FOUND"],
      ["unknownParticipants", 400, "UNKNOWN_PARTICIPANT"],
      ["alreadyScheduled", 409, "POLL_ALREADY_SCHEDULED"],
      ["unassigned", 409, "POLL_UNASSIGNED"],
    ])("should map %s to %i %s", async (reason, status, code) => {
      mockSchedulePoll.mockResolvedValue({ ok: false, reason });
      const res = await schedule({ optionId: "option-1" });
      await expectErrorEnvelope(res, { status, code });
    });

    it.each([
      ["CONFERENCING_NOT_CONNECTED", 400],
      ["CONFERENCING_MISSING_PERMISSION", 400],
      ["CONFERENCING_CANNOT_HOST", 400],
      ["CONFERENCING_FAILED", 502],
    ])("should map a conferencing failure %s to %i", async (code, status) => {
      mockSchedulePoll.mockResolvedValue({
        ok: false,
        reason: "conferencingFailed",
        code,
        message: `Zoom meeting could not be created (${code})`,
      });
      const res = await schedule({ optionId: "option-1" });
      await expectErrorEnvelope(res, { status, code });
    });

    it("should return 401 without authorization", async () => {
      const res = await app.request("/v1/polls/test-poll-id/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId: "option-1" }),
      });

      expect(res.status).toBe(401);
      expect(mockSchedulePoll).not.toHaveBeenCalled();
    });
  });

  describe("Error envelope", () => {
    const authed = { Authorization: `Bearer ${testApiKey}` };

    it("should return 400 INVALID_AUTHORIZATION_HEADER as JSON for a malformed Authorization header", async () => {
      const res = await app.request("/v1/polls", {
        method: "GET",
        headers: { Authorization: "Basic not-a-bearer-token" },
      });

      await expectErrorEnvelope(res, {
        status: 400,
        code: "INVALID_AUTHORIZATION_HEADER",
      });
      expect(res.headers.get("WWW-Authenticate")).toContain("invalid_request");
    });

    it("should return 400 VALIDATION_ERROR naming the fields, without echoing the body, for an invalid JSON body", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: { ...authed, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "date",
          options: [{ date: "not-a-date" }],
          secret: "do-not-echo",
        }),
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toContain("title:");
      expect(json.error.message).toContain("options.0.date:");
      expect(Object.keys(json.error).sort()).toEqual(["code", "message"]);
      expect(JSON.stringify(json)).not.toContain("do-not-echo");
      expect(json).not.toHaveProperty("success");
      expect(json).not.toHaveProperty("data");
      expect(mockCreatePoll).not.toHaveBeenCalled();
    });

    it("should return 400 VALIDATION_ERROR as JSON for an invalid query string", async () => {
      const res = await app.request("/v1/polls?limit=9999", {
        method: "GET",
        headers: authed,
      });

      const json = await expectErrorEnvelope(res, {
        status: 400,
        code: "VALIDATION_ERROR",
      });
      expect(json.error.message).toMatch(/^limit: /);
      expect(mockListPolls).not.toHaveBeenCalled();
    });

    it("should return 400 VALIDATION_ERROR as JSON for a malformed JSON body", async () => {
      const res = await app.request("/v1/polls", {
        method: "POST",
        headers: { ...authed, "Content-Type": "application/json" },
        body: "{not json",
      });

      await expectErrorEnvelope(res, { status: 400, code: "VALIDATION_ERROR" });
    });

    it("should return 404 NOT_FOUND as JSON for an unknown route", async () => {
      const res = await app.request("/v1/nope", {
        method: "GET",
        headers: authed,
      });

      await expectErrorEnvelope(res, { status: 404, code: "NOT_FOUND" });
    });

    it("should return 404 NOT_FOUND as JSON for an unsupported method on a known route", async () => {
      const res = await app.request("/v1/polls", {
        method: "PUT",
        headers: authed,
      });

      await expectErrorEnvelope(res, { status: 404, code: "NOT_FOUND" });
    });

    it("should return 500 INTERNAL_ERROR as JSON and log the error when a handler behind the rate limiter throws", async () => {
      const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
      onTestFinished(() => errorSpy.mockRestore());
      mockGetPollWithOptions.mockRejectedValue(new TypeError("db exploded"));

      const res = await app.request("/v1/polls/test-poll-id", {
        method: "GET",
        headers: authed,
      });

      const json = await expectErrorEnvelope(res, {
        status: 500,
        code: "INTERNAL_ERROR",
      });
      // Never leak the underlying error message to the client.
      expect(json.error.message).not.toContain("db exploded");
      // The request was counted by the limiter before the handler threw.
      expect(res.headers.get("RateLimit-Limit")).not.toBeNull();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy.mock.calls[0][0]).toMatchObject({
        service: "api-v1",
        statusCode: 500,
        errorType: "TypeError",
        errorMessage: "db exploded",
        spaceId: "test-space-id",
      });
    });

    it("should document the full error code list in the spec", async () => {
      const res = await app.request("/v1/openapi");
      const json = await res.json();

      for (const code of [
        "VALIDATION_ERROR",
        "UNAUTHORIZED",
        "INVALID_AUTHORIZATION_HEADER",
        "SPACE_NOT_PRO",
        "RATE_LIMIT_EXCEEDED",
        "NOT_FOUND",
        "POLL_NOT_FOUND",
        "ORGANIZER_NOT_MEMBER",
        "TOO_MANY_OPTIONS",
        "NO_OPTIONS_LEFT",
        "TENTATIVE_VOTES_IN_USE",
        "SERVICE_UNAVAILABLE",
        "INTERNAL_ERROR",
      ]) {
        expect(json.info.description).toContain(`\`${code}\``);
      }
    });
  });
});
