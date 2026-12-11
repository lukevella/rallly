// @vitest-environment node
import { expect, it, vi } from "vitest";

vi.mock("@/lib/maintenance-server", () => ({
  isMaintenanceActiveForRequest: async () => false,
}));
vi.mock("@/features/webhook/mutations", () => ({
  scheduleWebhookDispatch: vi.fn(),
}));
vi.mock("@/lib/posthog", () => ({
  identifyGroup: vi.fn(),
  track: vi.fn(),
  trackSystemEvent: vi.fn(),
  flushPostHog: vi.fn(),
}));

// biome-ignore lint/style/noRestrictedImports: Integration tests verify the real database state.
import { prisma } from "@rallly/database";
import { createUserDTO } from "@/features/user/data";
import { polls } from "@/trpc/routers/polls";

it.skipIf(!process.env.WAITLIST_DATABASE_TEST_URL)(
  "promotes FIFO when the organizer increases then removes the quota",
  async () => {
    const id = `waitlist-quota-${crypto.randomUUID()}`;
    const user = await prisma.user.create({
      data: { name: "Synthetic", email: `${id}@example.test` },
    });
    try {
      await prisma.poll.create({
        data: {
          id,
          title: "Synthetic",
          userId: user.id,
          timeZone: "UTC",
          maxParticipantsPerOption: 1,
        },
      });
      const option = await prisma.option.create({
        data: { pollId: id, startTime: new Date("2035-01-01"), duration: 60 },
      });
      const confirmed = await prisma.participant.create({
        data: {
          name: "confirmed",
          pollId: id,
          token: `${id}-0`,
          votes: { create: { pollId: id, optionId: option.id, type: "yes" } },
        },
      });
      const a = await prisma.participant.create({
        data: { name: "first", pollId: id, token: `${id}-1` },
      });
      const b = await prisma.participant.create({
        data: { name: "second", pollId: id, token: `${id}-2` },
      });
      await prisma.waitlistEntry.create({
        data: { participantId: a.id, optionId: option.id },
      });
      await prisma.waitlistEntry.create({
        data: { participantId: b.id, optionId: option.id },
      });
      const caller = polls.createCaller({
        user: createUserDTO(user),
        identifier: id,
      });
      expect(
        await caller.modify({ pollId: id, maxParticipantsPerOption: 2 }),
      ).toEqual({ ok: true });
      expect(
        await prisma.vote.count({
          where: { participantId: a.id, optionId: option.id, type: "yes" },
        }),
      ).toBe(1);
      expect(
        await prisma.waitlistEntry.count({
          where: { participantId: b.id, optionId: option.id },
        }),
      ).toBe(1);
      expect(
        await caller.modify({ pollId: id, maxParticipantsPerOption: null }),
      ).toEqual({ ok: true });
      expect(
        await prisma.vote.count({
          where: { pollId: id, optionId: option.id, type: "yes" },
        }),
      ).toBe(3);
      expect(
        await prisma.waitlistEntry.count({ where: { optionId: option.id } }),
      ).toBe(0);
      expect(confirmed.id).toBeTruthy();
    } finally {
      await prisma.poll.deleteMany({ where: { id } });
      await prisma.user.deleteMany({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  },
  30000,
);
