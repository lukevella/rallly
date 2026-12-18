import { beforeEach, describe, expect, it, vi } from "vitest";
import { countEmailInvitesSentToday } from "./data";

const { mockCount, AnyNull } = vi.hoisted(() => ({
  mockCount: vi.fn(),
  AnyNull: Symbol("AnyNull"),
}));

vi.mock("@rallly/database", () => ({
  Prisma: { AnyNull },
  prisma: { pollActivity: { count: mockCount } },
}));

type CountArgs = {
  where: {
    userId: string;
    createdAt: { gte: Date };
    OR: Array<{ type: string; OR?: unknown[] }>;
  };
};

const countedWhere = () => (mockCount.mock.calls[0]?.[0] as CountArgs).where;

describe("countEmailInvitesSentToday", () => {
  beforeEach(() => {
    mockCount.mockReset();
    mockCount.mockResolvedValue(3);
  });

  it("counts invites whose email is still being sent", async () => {
    await countEmailInvitesSentToday({ userId: "user-1" });

    // A pending invite has no invite_sent yet: without it, concurrent sends
    // would each see the cap unspent.
    expect(countedWhere().OR).toContainEqual({ type: "invite_pending" });
  });

  it("counts sent invites only when they were emailed", async () => {
    await countEmailInvitesSentToday({ userId: "user-1" });

    expect(countedWhere().OR).toContainEqual({
      type: "invite_sent",
      OR: [
        { payload: { path: ["emailed"], equals: true } },
        { payload: { path: ["emailed"], equals: AnyNull } },
      ],
    });
    expect(countedWhere().OR).toHaveLength(2);
  });

  it("scopes the count to the sender's last 24 hours", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-18T12:00:00Z") });
    try {
      await expect(
        countEmailInvitesSentToday({ userId: "user-1" }),
      ).resolves.toBe(3);
    } finally {
      vi.useRealTimers();
    }

    expect(countedWhere().userId).toBe("user-1");
    expect(countedWhere().createdAt.gte).toEqual(
      new Date("2026-12-17T12:00:00Z"),
    );
  });

  it("counts inside the caller's transaction when given one", async () => {
    const txCount = vi.fn().mockResolvedValue(7);
    const db = { pollActivity: { count: txCount } } as unknown as Parameters<
      typeof countEmailInvitesSentToday
    >[0]["db"];

    await expect(
      countEmailInvitesSentToday({ db, userId: "user-1" }),
    ).resolves.toBe(7);
    expect(txCount).toHaveBeenCalledOnce();
    expect(mockCount).not.toHaveBeenCalled();
  });
});
