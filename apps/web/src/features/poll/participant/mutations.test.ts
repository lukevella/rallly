import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/features/activity/mutations", () => ({
  recordPollActivities: vi.fn(),
}));
vi.mock("@/features/poll/invite/mutations", () => ({
  attachParticipantToInvite: vi.fn(),
  findPendingPollInvite: vi.fn(),
  findPollInviteForParticipant: vi.fn(),
}));
vi.mock("@/features/poll/mutations", () => ({ revalidatePollPages: vi.fn() }));
vi.mock("@/features/webhook/mutations", () => ({
  scheduleWebhookDispatch: vi.fn(),
}));

import { addParticipant } from "./mutations";

const { mockQueryRaw } = vi.hoisted(() => ({ mockQueryRaw: vi.fn() }));

vi.mock("@rallly/database", () => {
  const tx = {
    $queryRaw: mockQueryRaw,
    option: {
      findMany: vi.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]),
    },
    participant: { count: vi.fn().mockResolvedValue(0), findFirst: vi.fn() },
  };
  return {
    prisma: {
      poll: {
        findUnique: vi.fn().mockResolvedValue({ user: null, space: null }),
      },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});

const pollRow = (overrides: Record<string, unknown> = {}) => [
  {
    status: "open",
    deleted: false,
    allow_tentative_votes: true,
    deadline: null,
    expired: false,
    ...overrides,
  },
];

const add = (votes: { optionId: string; type: "yes" | "no" | "ifNeedBe" }[]) =>
  addParticipant({
    pollId: "p",
    userId: "u",
    locale: "en",
    name: "Ada",
    votes,
  });

describe("poll expiry", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses a response after the deadline even though the poll is still open", async () => {
    mockQueryRaw.mockResolvedValue(pollRow({ expired: true }));

    await expect(add([{ optionId: "a", type: "yes" }])).resolves.toEqual({
      ok: false,
      reason: "closed",
    });
  });
});
