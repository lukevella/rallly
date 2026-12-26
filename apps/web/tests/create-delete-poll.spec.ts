import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { NewPollPage } from "./new-poll-page";
import { createUserInDb, loginWithEmail } from "./test-utils";

test.describe.serial(() => {
  let page: Page;
  let pollId: string;

  const hostEmail = `create-delete-${randomUUID()}@example.com`;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await createUserInDb({ email: hostEmail, name: "Create Host" });
    await loginWithEmail(page, { email: hostEmail });
  });

  test.afterAll(async () => {
    await page?.close();
    await prisma.user.deleteMany({ where: { email: hostEmail } });
  });

  test("create a new poll", async () => {
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    // Leaves the require email switch at its default, so the stored value
    // checks what an untouched form submits.
    ({ pollId } = await newPollPage.create({
      name: "Monthly Meetup",
      requireEmail: true,
    }));

    await expect(
      page.getByRole("heading", { name: "Monthly Meetup" }).first(),
    ).toBeVisible();
    expect(
      await prisma.poll.findUnique({
        where: { id: pollId },
        select: { requireParticipantEmail: true },
      }),
    ).toEqual({ requireParticipantEmail: true });
  });

  // delete the poll we just created
  test("delete existing poll", async () => {
    await page.getByRole("button", { name: "Poll options" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    const deletePollDialog = page.getByRole("alertdialog");

    await deletePollDialog.getByRole("button", { name: "delete" }).click();

    // The redirect can take longer than the 5s default on the dev server.
    await expect(page).toHaveURL("/polls", {
      timeout: 15_000,
    });

    // The soft delete records the transition the poll's webhooks are built
    // from.
    expect(
      await prisma.pollActivity.count({
        where: { pollId, type: "poll_deleted" },
      }),
    ).toBe(1);
  });
});
