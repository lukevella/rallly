import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { captureOne, getMessages } from "@rallly/test-helpers";
import {
  createUserInDb,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

const DAY = 24 * 60 * 60 * 1000;

async function seedPoll({
  id,
  userId,
  spaceId,
}: {
  id: string;
  userId?: string;
  spaceId?: string;
}) {
  const start = new Date(Date.now() + 10 * DAY);
  start.setUTCHours(9, 0, 0, 0);
  await prisma.poll.create({
    data: {
      id,
      title: `Poll ${id}`,
      kind: "time",
      timeZone: "UTC",
      userId,
      spaceId,
      options: { create: [{ startTime: start, duration: 60 }] },
    },
  });
}

async function respond(page: Page, { name, email }: Record<string, string>) {
  const option = page
    .getByRole("main")
    .locator("fieldset:has(input[type=radio])")
    .first();
  await option.getByRole("radio", { name: "Yes", exact: true }).focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("textbox", { name: "Email (optional)" }).fill(email);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(
    page.getByRole("heading", { name: `Thanks, ${name}` }),
  ).toBeVisible();
}

test.describe("Self-managed participant emails", () => {
  const suffix = randomUUID().slice(0, 8);
  const selfManagedPollId = `self-managed-${suffix}`;
  const controlPollId = `self-managed-control-${suffix}`;
  const hostEmail = `self-managed-host-${suffix}@example.com`;
  let hostId: string;
  let spaceId: string;

  test.beforeAll(async () => {
    const host = await createUserInDb({
      email: hostEmail,
      name: "Self Managed Host",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: host.id },
    });
    hostId = host.id;
    spaceId = space.id;
    // Email invites are a Pro feature.
    await upgradeSpaceToPro({ spaceId, userId: hostId, seats: 1 });
    await prisma.space.update({
      where: { id: space.id },
      data: { selfManagedParticipantEmails: true },
    });
    await seedPoll({
      id: selfManagedPollId,
      userId: host.id,
      spaceId: space.id,
    });
    await seedPoll({ id: controlPollId });
  });

  test("a response gets no confirmation email", async ({ browser }) => {
    const silentAddress = `self-managed-voter-${suffix}@example.com`;
    const controlAddress = `self-managed-control-${suffix}@example.com`;

    const silent = await browser.newPage();
    await silent.goto(`/invite/${selfManagedPollId}`);
    await respond(silent, { name: "Silent Voter", email: silentAddress });

    // The control poll's confirmation is sent after the self-managed one
    // would have been, so its arrival shows the mailer has caught up.
    const control = await browser.newPage();
    await control.goto(`/invite/${controlPollId}`);
    await respond(control, { name: "Control Voter", email: controlAddress });
    await captureOne(controlAddress);

    const { messages } = await getMessages();
    expect(
      messages.filter((msg) =>
        msg.To.some((recipient) => recipient.Address === silentAddress),
      ),
    ).toHaveLength(0);
  });

  test("an edit link request is recorded, not emailed", async ({ page }) => {
    const address = `self-managed-lost-link-${suffix}@example.com`;
    const option = await prisma.option.findFirstOrThrow({
      where: { pollId: selfManagedPollId },
    });
    const participant = await prisma.participant.create({
      data: {
        name: "Lost Link",
        email: address,
        locale: "en",
        token: randomUUID().replace(/-/g, ""),
        pollId: selfManagedPollId,
        votes: {
          create: {
            optionId: option.id,
            pollId: selfManagedPollId,
            type: "yes",
          },
        },
      },
    });

    await page.goto(`/invite/${selfManagedPollId}`);
    await page.getByRole("button", { name: "Already voted?" }).click();
    const sheet = page.getByRole("dialog", { name: "Already voted?" });
    await sheet.getByLabel("Email").fill(address);
    await sheet.getByRole("button", { name: "Send link" }).click();
    await expect(sheet.getByText("Check your email")).toBeVisible();

    // The request runs after the response, so wait for its record.
    await expect
      .poll(() =>
        prisma.pollActivity.count({
          where: {
            pollId: selfManagedPollId,
            type: "edit_link_requested",
            participantId: participant.id,
          },
        }),
      )
      .toBe(1);
    const { messages } = await getMessages();
    expect(
      messages.filter((msg) =>
        msg.To.some((recipient) => recipient.Address === address),
      ),
    ).toHaveLength(0);
  });

  test("an email invite is recorded with its link, not emailed", async ({
    page,
  }) => {
    const address = `self-managed-invitee-${suffix}@example.com`;
    await loginWithEmail(page, { email: hostEmail });
    await page.goto(`/polls/${selfManagedPollId}`);
    await page.getByRole("button", { name: "Invite by email" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Invite by email" });
    await dialog.getByLabel("Email addresses").fill(address);
    await dialog.getByRole("button", { name: "Add" }).click();
    await dialog.getByRole("button", { name: "Send 1 invite" }).click();
    await expect(page.getByText("1 invite sent")).toBeVisible();

    const invite = await prisma.pollInvite.findUniqueOrThrow({
      where: { pollId_email: { pollId: selfManagedPollId, email: address } },
    });
    const activity = await prisma.pollActivity.findFirstOrThrow({
      where: { inviteId: invite.id, type: "invite_sent" },
    });
    expect(activity.payload).toMatchObject({
      email: address,
      inviteUrl: expect.stringContaining(`token=${invite.token}`),
    });
    const { messages } = await getMessages();
    expect(
      messages.filter((msg) =>
        msg.To.some((recipient) => recipient.Address === address),
      ),
    ).toHaveLength(0);
  });

  test("finalizing records who to notify without emailing them", async ({
    page,
  }) => {
    const pollId = `self-managed-finalize-${suffix}`;
    await seedPoll({ id: pollId, userId: hostId, spaceId });
    const option = await prisma.option.findFirstOrThrow({ where: { pollId } });
    const participant = await prisma.participant.create({
      data: {
        name: "Notified Voter",
        email: `self-managed-notified-${suffix}@example.com`,
        locale: "en",
        token: randomUUID().replace(/-/g, ""),
        pollId,
        votes: { create: { optionId: option.id, pollId, type: "yes" } },
      },
    });

    await loginWithEmail(page, { email: hostEmail });
    await page.goto(`/polls/${pollId}/results`);
    await page.getByRole("button", { name: /^Pick / }).click();

    // The host still chooses who hears about the date.
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("combobox", { name: "Notify participants" }),
    ).toContainText("Email all participants");
    await dialog
      .getByRole("button", { name: "Finalize and notify 1 participant" })
      .click();
    await expect(dialog.getByText("Date scheduled")).toBeVisible();

    const { scheduledEventId } = await prisma.poll.findUniqueOrThrow({
      where: { id: pollId },
      select: { scheduledEventId: true },
    });
    expect(
      await prisma.queuedEmail.count({
        where: { batchId: scheduledEventId ?? "" },
      }),
    ).toBe(0);

    // The selection goes to the space's webhook instead.
    const activity = await prisma.pollActivity.findFirstOrThrow({
      where: { pollId, type: "poll_scheduled" },
    });
    expect(activity.payload).toMatchObject({
      notifyParticipantIds: [participant.id],
    });
  });
});
