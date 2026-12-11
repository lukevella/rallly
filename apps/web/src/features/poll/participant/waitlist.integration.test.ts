// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Set explicitly to a dedicated PostgreSQL database; the suite only removes its own fixtures.
const databaseUrl = process.env.WAITLIST_DATABASE_TEST_URL;
vi.mock("@/features/poll/mutations", () => ({ revalidatePollPages: vi.fn() }));
vi.mock("@/features/webhook/mutations", () => ({
  scheduleWebhookDispatch: vi.fn(),
}));

// biome-ignore lint/style/noRestrictedImports: Integration tests verify the real database state.
import { prisma } from "@rallly/database";
import {
  addParticipant,
  changeWaitlist,
  deleteParticipant,
  updateParticipantVotes,
} from "./mutations";
import { promoteWaitlist } from "./waitlist/mutations";

const run = databaseUrl ? describe : describe.skip;
run("waitlist with PostgreSQL transactions", () => {
  const pollId = `waitlist-integration-${crypto.randomUUID()}`;
  let userId: string;
  let optionId: string;
  const add = async (name: string, type: "yes" | "no") => {
    const result = await addParticipant({
      pollId,
      userId,
      locale: "en",
      name,
      votes: [{ optionId, type }],
    });
    if (!result.ok) throw new Error(result.reason);
    return result.participant.id;
  };
  const wait = (participantId: string, join = true) =>
    changeWaitlist({ pollId, participantId, optionId, join });
  const vote = (participantId: string, type: "yes" | "no") =>
    updateParticipantVotes({
      pollId,
      participantId,
      actorUserId: userId,
      votes: [{ optionId, type }],
    });
  const yesCount = () =>
    prisma.vote.count({ where: { pollId, optionId, type: "yes" } });
  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { name: "Synthetic", email: `${pollId}@example.test` },
    });
    userId = user.id;
    await prisma.poll.create({
      data: {
        id: pollId,
        title: "Synthetic waitlist",
        maxParticipantsPerOption: 1,
      },
    });
    optionId = (
      await prisma.option.create({
        data: { pollId, startTime: new Date("2035-01-01"), duration: 60 },
      })
    ).id;
  }, 30000);
  afterAll(async () => {
    await prisma.poll.deleteMany({ where: { id: pollId } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });
  it("joins once, leaves, and promotes FIFO after vote withdrawal and deletion", async () => {
    const confirmed = await add("confirmed", "yes");
    const a = await add("A", "no");
    const b = await add("B", "no");
    const c = await add("C", "no");
    expect(await Promise.all([wait(a), wait(a)])).toEqual([
      { ok: true },
      { ok: true },
    ]);
    expect(await wait(confirmed)).toMatchObject({
      ok: false,
      reason: "alreadyConfirmed",
    });
    expect(await wait(b)).toEqual({ ok: true });
    expect(await wait(c)).toEqual({ ok: true });
    expect(await prisma.waitlistEntry.count({ where: { optionId } })).toBe(3);
    expect(await wait(b, false)).toEqual({ ok: true });
    expect(await wait(b)).toEqual({ ok: true });
    expect(
      await deleteParticipant({
        pollId,
        participantId: b,
        actorUserId: userId,
      }),
    ).toEqual({ ok: true });
    expect(
      await prisma.waitlistEntry.count({ where: { participantId: b } }),
    ).toBe(0);
    expect(await vote(confirmed, "no")).toEqual({ ok: true });
    expect(
      await prisma.vote.count({
        where: { participantId: a, optionId, type: "yes" },
      }),
    ).toBe(1);
    expect(
      await prisma.waitlistEntry.count({
        where: { participantId: a, optionId },
      }),
    ).toBe(0);
    expect(
      await deleteParticipant({
        pollId,
        participantId: a,
        actorUserId: userId,
      }),
    ).toEqual({ ok: true });
    expect(
      await prisma.vote.count({
        where: { participantId: c, optionId, type: "yes" },
      }),
    ).toBe(1);
    expect(await yesCount()).toBe(1);
  }, 30000);
  it("serializes concurrent claims and promotes queued participants when cap grows or is removed", async () => {
    await prisma.participant.deleteMany({ where: { pollId } });
    const a = await add("A2", "no");
    const b = await add("B2", "no");
    expect(
      await updateParticipantVotes({
        pollId,
        participantId: a,
        actorUserId: userId,
        votes: [
          { optionId, type: "yes" },
          { optionId, type: "yes" },
        ],
      }),
    ).toMatchObject({ ok: false, reason: "duplicateOptions" });
    const results = await Promise.all([vote(a, "yes"), vote(b, "yes")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      results.filter((r) => !r.ok && r.reason === "optionFull"),
    ).toHaveLength(1);
    const loser = results[0].ok ? b : a;
    expect(await wait(loser)).toEqual({ ok: true });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
      await tx.poll.update({
        where: { id: pollId },
        data: { maxParticipantsPerOption: 2 },
      });
      await promoteWaitlist(tx, pollId);
    });
    expect(await yesCount()).toBe(2);
    const next = await add("unlimited", "no");
    expect(await wait(next)).toEqual({ ok: true });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
      await tx.poll.update({
        where: { id: pollId },
        data: { maxParticipantsPerOption: null },
      });
      await promoteWaitlist(tx, pollId);
    });
    expect(await yesCount()).toBe(3);
    expect(await prisma.waitlistEntry.count({ where: { optionId } })).toBe(0);
    expect(await wait(next)).toMatchObject({
      ok: false,
      reason: "alreadyConfirmed",
    });
    const another = await add("no quota", "no");
    expect(await wait(another)).toMatchObject({
      ok: false,
      reason: "optionNotFull",
    });
  }, 30000);
  it("refuses after closure and after expiry while waiting for the poll lock", async () => {
    await prisma.poll.update({
      where: { id: pollId },
      data: { status: "closed" },
    });
    const participant = await prisma.participant.findFirstOrThrow({
      where: { pollId },
    });
    expect(await wait(participant.id)).toMatchObject({
      ok: false,
      reason: "closed",
    });
    await prisma.poll.update({
      where: { id: pollId },
      data: {
        status: "open",
        maxParticipantsPerOption: 1,
        deadline: new Date(Date.now() + 2000),
      },
    });
    let release!: () => void;
    let locked!: () => void;
    const acquired = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locker = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
        locked();
        await hold;
      },
      { timeout: 10000 },
    );
    await acquired;
    const pending = wait(participant.id);
    const pendingVote = vote(participant.id, "no");
    await new Promise((resolve) => setTimeout(resolve, 2600));
    release();
    await locker;
    expect(await pending).toMatchObject({ ok: false, reason: "closed" });
    expect(await pendingVote).toMatchObject({ ok: false, reason: "closed" });
    expect(await prisma.waitlistEntry.count({ where: { optionId } })).toBe(0);
  }, 30000);
  it("does not promote after expiration or closure, even when seats are free", async () => {
    await prisma.poll.update({
      where: { id: pollId },
      data: { deadline: null, maxParticipantsPerOption: 1 },
    });
    const waiting = await add("late waiter", "no");
    expect(await wait(waiting)).toEqual({ ok: true });
    await prisma.poll.update({
      where: { id: pollId },
      data: { deadline: new Date(Date.now() - 1000) },
    });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
      await tx.poll.update({
        where: { id: pollId },
        data: { maxParticipantsPerOption: null },
      });
      await promoteWaitlist(tx, pollId);
    });
    expect(
      await prisma.waitlistEntry.count({
        where: { participantId: waiting, optionId },
      }),
    ).toBe(1);
    expect(
      await prisma.vote.count({
        where: { participantId: waiting, optionId, type: "yes" },
      }),
    ).toBe(0);
    await prisma.poll.update({
      where: { id: pollId },
      data: { deadline: null, status: "closed" },
    });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
      await promoteWaitlist(tx, pollId);
    });
    expect(
      await prisma.waitlistEntry.count({
        where: { participantId: waiting, optionId },
      }),
    ).toBe(1);
  }, 30000);

  it("preserves a queued promotion against a concurrent claim for the freed seat", async () => {
    await prisma.participant.deleteMany({ where: { pollId } });
    await prisma.poll.update({
      where: { id: pollId },
      data: { status: "open", deadline: null, maxParticipantsPerOption: 1 },
    });
    const confirmed = await add("confirmed race", "yes");
    const waiting = await add("waiting race", "no");
    const competitor = await add("competitor race", "no");
    expect(await wait(waiting)).toEqual({ ok: true });
    const [withdrawal, claim] = await Promise.all([
      vote(confirmed, "no"),
      vote(competitor, "yes"),
    ]);
    expect(withdrawal).toEqual({ ok: true });
    expect(claim).toMatchObject({ ok: false, reason: "optionFull" });
    expect(await yesCount()).toBe(1);
    expect(
      await prisma.vote.count({
        where: { participantId: waiting, optionId, type: "yes" },
      }),
    ).toBe(1);
    expect(await prisma.waitlistEntry.count({ where: { optionId } })).toBe(0);
  }, 30000);

  it("continues accepting concurrent yes votes when there is no quota", async () => {
    await prisma.participant.deleteMany({ where: { pollId } });
    await prisma.poll.update({
      where: { id: pollId },
      data: { status: "open", deadline: null, maxParticipantsPerOption: null },
    });
    const a = await add("unlimited A", "no");
    const b = await add("unlimited B", "no");
    expect(await Promise.all([vote(a, "yes"), vote(b, "yes")])).toEqual([
      { ok: true },
      { ok: true },
    ]);
    expect(await yesCount()).toBe(2);
  }, 30000);
});
