import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { sendPollInvite } from "@/features/poll/invite/mutations";
import { claimGuestPoll } from "@/features/poll/mutations";
import { Database } from "@/lib/effect/db";
import { createUserInDb, fromNow } from "./test-utils";

/**
 * Prisma compiles a case-insensitive `equals` to ILIKE, where an underscore
 * matches any character. `sam_lee@` and `sam.lee@` are different mailboxes, so
 * no lookup that proves who someone is may confuse them.
 */
test.describe("underscores in email addresses", () => {
  const suffix = randomUUID().slice(0, 8);
  const dotAddress = `sam.lee-${suffix}@example.com`;
  const underscoreAddress = `sam_lee-${suffix}@example.com`;
  const hostEmail = `wildcard-host-${suffix}@example.com`;
  const guestEmail = `wildcard-guest-${suffix}@example.com`;
  const pollIds: string[] = [];
  let hostId: string;
  let guestId: string;
  let spaceId: string;

  async function seedPoll(data: {
    userId: string;
    spaceId?: string;
    recoveryEmail?: string;
  }) {
    const id = `wildcard-${randomUUID()}`;
    pollIds.push(id);
    await prisma.poll.create({
      data: {
        id,
        title: "Wildcard poll",
        kind: "time",
        timeZone: "UTC",
        options: {
          create: [{ startTime: fromNow({ days: 10 }), duration: 60 }],
        },
        ...data,
      },
    });
    return id;
  }

  async function seedResponse(pollId: string, email: string) {
    return prisma.participant.create({
      data: {
        name: email,
        email,
        locale: "en",
        token: randomUUID().replace(/-/g, ""),
        pollId,
      },
    });
  }

  test.beforeAll(async () => {
    const host = await createUserInDb({ email: hostEmail, name: "Host" });
    const guest = await createUserInDb({
      email: guestEmail,
      name: "Guest",
      isAnonymous: true,
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: host.id },
    });
    hostId = host.id;
    guestId = guest.id;
    spaceId = space.id;
  });

  test.afterAll(async () => {
    await prisma.poll.deleteMany({ where: { id: { in: pollIds } } });
    await prisma.user.deleteMany({
      where: { email: { in: [hostEmail, guestEmail] } },
    });
  });

  // The page hides the button from other addresses, so the mutation is called
  // directly, as a forged action request would.
  const claim = (pollId: string, email: string) =>
    Effect.runPromise(
      claimGuestPoll({ pollId, email, userId: hostId, spaceId }).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );

  test("a guest poll is not claimable from a lookalike address", async () => {
    const pollId = await seedPoll({
      userId: guestId,
      recoveryEmail: dotAddress,
    });

    expect(await claim(pollId, underscoreAddress)).toBe(false);
    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect(poll.userId).toBe(guestId);
    expect(poll.spaceId).toBeNull();
  });

  test("a guest poll is claimable from its own underscore address in any case", async () => {
    const pollId = await seedPoll({
      userId: guestId,
      recoveryEmail: underscoreAddress,
    });

    expect(await claim(pollId, underscoreAddress.toUpperCase())).toBe(true);
    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect(poll.userId).toBe(hostId);
  });

  test("edit links go out only for responses left under the exact address", async ({
    page,
  }) => {
    const pollId = await seedPoll({ userId: hostId, spaceId });
    await seedResponse(pollId, dotAddress);
    const own = await seedResponse(pollId, underscoreAddress);

    await page.goto(`/invite/${pollId}`);
    await page.getByRole("button", { name: "Already voted?" }).click();
    const sheet = page.getByRole("dialog", { name: "Already voted?" });
    await sheet.getByLabel("Email").fill(underscoreAddress.toUpperCase());
    await sheet.getByRole("button", { name: "Send link" }).click();
    await expect(sheet.getByText("Check your email")).toBeVisible();

    // One write records every response the email will link to.
    const requestedFor = async () => {
      const activities = await prisma.pollActivity.findMany({
        where: { pollId, type: "edit_link_requested" },
        select: { participantId: true },
      });
      return activities.map(({ participantId }) => participantId);
    };
    await expect
      .poll(async () => (await requestedFor()).length)
      .toBeGreaterThan(0);
    expect(await requestedFor()).toEqual([own.id]);
  });

  // A live invite is the next refusal after the response check, so reaching it
  // shows the check passed without sending anything.
  const invite = (pollId: string, email: string) =>
    Effect.runPromise(
      sendPollInvite({ pollId, email, userId: hostId }).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );

  test("a lookalike response does not count as the invitee's", async () => {
    const pollId = await seedPoll({ userId: hostId, spaceId });
    await seedResponse(pollId, dotAddress);
    await prisma.pollInvite.create({
      data: { pollId, email: underscoreAddress, token: randomUUID() },
    });

    expect(await invite(pollId, underscoreAddress)).toEqual({
      ok: false,
      reason: "alreadyInvited",
    });
  });

  test("the invitee's own response counts in any case", async () => {
    const pollId = await seedPoll({ userId: hostId, spaceId });
    await seedResponse(pollId, underscoreAddress);

    expect(await invite(pollId, underscoreAddress.toUpperCase())).toEqual({
      ok: false,
      reason: "alreadyResponded",
    });
  });
});
