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

import { addParticipant, updateParticipantVotes } from "./mutations";

const { mockQueryRaw, mockGroupBy, mockVoteDeleteMany } = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
  mockGroupBy: vi.fn(),
  mockVoteDeleteMany: vi.fn(),
}));

vi.mock("@rallly/database", () => {
  const tx = {
    $queryRaw: mockQueryRaw,
    option: {
      findMany: vi.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]),
    },
    vote: { groupBy: mockGroupBy, deleteMany: mockVoteDeleteMany },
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
    max_participants_per_option: null,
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

describe("participant limit per option", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses a yes on an option that has reached the limit", async () => {
    mockQueryRaw.mockResolvedValue(pollRow({ max_participants_per_option: 2 }));
    mockGroupBy.mockResolvedValue([{ optionId: "a", _count: { _all: 2 } }]);

    await expect(add([{ optionId: "a", type: "yes" }])).resolves.toEqual({
      ok: false,
      reason: "optionFull",
    });
  });

  it("only counts yes answers, so if need be and no never need a seat", async () => {
    mockQueryRaw.mockResolvedValue(pollRow({ max_participants_per_option: 1 }));

    await add([
      { optionId: "a", type: "ifNeedBe" },
      { optionId: "b", type: "no" },
    ]).catch(() => undefined);

    expect(mockGroupBy).not.toHaveBeenCalled();
  });

  it("leaves the response being edited out of the count", async () => {
    mockQueryRaw.mockResolvedValue(pollRow({ max_participants_per_option: 1 }));
    mockGroupBy.mockResolvedValue([]);

    await updateParticipantVotes({
      participantId: "me",
      pollId: "p",
      actorUserId: "u",
      votes: [{ optionId: "a", type: "yes" }],
    }).catch(() => undefined);

    expect(mockGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          participantId: { not: "me" },
          type: "yes",
        }),
      }),
    );
  });

  it("does not check seats when the poll has no limit", async () => {
    mockQueryRaw.mockResolvedValue(pollRow());

    await add([{ optionId: "a", type: "yes" }]).catch(() => undefined);

    expect(mockGroupBy).not.toHaveBeenCalled();
  });
});
