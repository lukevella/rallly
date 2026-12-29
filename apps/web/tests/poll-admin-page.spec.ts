import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  captureOne,
  deleteAllMessages,
  getMessages,
} from "@rallly/test-helpers";
import { createUserInDb, loginWithEmail } from "./test-utils";

/**
 * The new poll page (/polls/[id]) end to end: its Results tab recommends the best date and
 * finalizes it, emailing only the recipients left in the To field.
 */

const POLL_ID = "poll-admin-page-poll";
const HOST_EMAIL = "poll-admin-page-host@rallly.co";
const ALICE = "poll-admin-page-alice@example.com";
const BOB = "poll-admin-page-bob@example.com";
const YEAR = new Date().getFullYear() + 1;

async function cleanup() {
  const poll = await prisma.poll.findUnique({
    where: { id: POLL_ID },
    select: { scheduledEventId: true },
  });
  await prisma.poll.deleteMany({ where: { id: POLL_ID } });
  if (poll?.scheduledEventId) {
    await prisma.scheduledEvent.deleteMany({
      where: { id: poll.scheduledEventId },
    });
  }
  await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
}

test.describe("poll admin page", () => {
  test.beforeEach(async () => {
    await cleanup();
    await deleteAllMessages();
  });

  test.afterAll(async () => {
    await cleanup();
    await deleteAllMessages();
  });

  test("finalizes the best date and notifies only the chosen recipients", async ({
    page,
  }) => {
    const user = await createUserInDb({ email: HOST_EMAIL, name: "Page Host" });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    const poll = await prisma.poll.create({
      data: {
        id: POLL_ID,
        title: "Poll Admin Page Poll",
        userId: user.id,
        spaceId: space.id,
        timeZone: "Europe/London",
        options: {
          create: [
            // Everyone can make both, but only the first has no if need be,
            // so it alone is the best date.
            {
              startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
              duration: 60,
            },
            {
              startTime: new Date(`${YEAR}-09-11T09:00:00.000Z`),
              duration: 60,
            },
          ],
        },
      },
      include: { options: { orderBy: { startTime: "asc" } } },
    });
    const [best, other] = poll.options;
    const participants = [
      { name: "Alice", email: ALICE, votes: ["yes", "yes"] },
      { name: "Bob", email: BOB, votes: ["yes", "ifNeedBe"] },
      { name: "Carol", email: null, votes: ["yes", "yes"] },
    ] as const;
    for (const [index, p] of participants.entries()) {
      await prisma.participant.create({
        data: {
          name: p.name,
          email: p.email,
          locale: "en",
          token: `poll-admin-page-token-${index}-${Date.now()}`,
          pollId: poll.id,
          votes: {
            create: [
              { optionId: best.id, pollId: poll.id, type: p.votes[0] },
              { optionId: other.id, pollId: poll.id, type: p.votes[1] },
            ],
          },
        },
      });
    }

    await loginWithEmail(page, { email: HOST_EMAIL });
    await page.goto(`/polls/${poll.id}`);
    await page.getByRole("link", { name: "Results", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/polls/${poll.id}/results$`));

    // One best date: the results star only that row, sorted to the top. The
    // list shows the month and day apart, so the pick button names the date.
    const pickBest = page.getByRole("button", { name: /^Pick .*September 10/ });
    await expect(pickBest).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Best date", exact: true }),
    ).toHaveCount(1);

    await pickBest.click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Notify participants" }),
    ).toBeVisible();
    // This host doesn't have the calendars feature.
    await expect(
      dialog.getByRole("combobox", { name: "Add to calendar" }),
    ).toHaveCount(0);

    // Emailing everyone is the default; the list shows only for specific
    // participants and starts empty. Carol has no email to send to.
    const notifyMode = dialog.getByRole("combobox", {
      name: "Notify participants",
    });
    await expect(notifyMode).toContainText("Email all participants");
    await expect(dialog.getByLabel("Alice")).toHaveCount(0);
    await notifyMode.click();
    await page
      .getByRole("option", { name: "Email specific participants…" })
      .click();
    await expect(dialog.getByLabel("Carol")).toBeDisabled();
    await dialog.getByLabel("Alice").check();

    await dialog
      .getByRole("button", { name: "Finalize and notify 1 participant" })
      .click();
    await expect(dialog.getByText("Date scheduled")).toBeVisible();

    const { email } = await captureOne(ALICE);
    expect(email.Subject).toBe("Date booked for Poll Admin Page Poll");

    const scheduled = await prisma.poll.findUniqueOrThrow({
      where: { id: poll.id },
      select: { status: true, scheduledEventId: true },
    });
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.scheduledEventId).not.toBeNull();

    const { messages } = await getMessages();
    expect(messages.some((m) => m.To.some((to) => to.Address === BOB))).toBe(
      false,
    );
  });
  test("gives an unpinned poll's event its entry time zone", async ({
    page,
  }) => {
    const user = await createUserInDb({ email: HOST_EMAIL, name: "Page Host" });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    const poll = await prisma.poll.create({
      data: {
        id: POLL_ID,
        title: "Poll Admin Page Poll",
        userId: user.id,
        spaceId: space.id,
        // The entry zone differs from the owner's, so the event zone can only
        // come from the entry zone.
        timeZone: "America/St_Johns",
        displayTimeZone: null,
        floating: false,
        options: {
          create: [
            {
              startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
              duration: 60,
            },
          ],
        },
      },
      include: { options: true },
    });
    await prisma.participant.create({
      data: {
        name: "Alice",
        email: ALICE,
        locale: "en",
        token: `poll-admin-page-token-zone-${Date.now()}`,
        pollId: poll.id,
        votes: {
          create: [
            { optionId: poll.options[0].id, pollId: poll.id, type: "yes" },
          ],
        },
      },
    });

    await loginWithEmail(page, { email: HOST_EMAIL });
    await prisma.user.update({
      where: { id: user.id },
      data: { timeZone: "Asia/Kathmandu" },
    });
    await page.goto(`/polls/${poll.id}/results`);
    await page.getByRole("button", { name: /^Pick .*September 10/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("button", { name: "Finalize and notify 1 participant" })
      .click();
    await expect(dialog.getByText("Date scheduled")).toBeVisible();

    const { scheduledEvent } = await prisma.poll.findUniqueOrThrow({
      where: { id: poll.id },
      select: {
        scheduledEvent: {
          select: {
            timeZone: true,
            invites: { select: { inviteeTimeZone: true, token: true } },
          },
        },
      },
    });
    expect(scheduledEvent?.timeZone).toBe("America/St_Johns");
    // Alice has no zone of her own, so her email falls back to the event's.
    expect(scheduledEvent?.invites).toEqual([
      {
        inviteeTimeZone: "America/St_Johns",
        token: expect.stringMatching(/^[0-9A-Za-z]{32}$/),
      },
    ]);
  });
});
