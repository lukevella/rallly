import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { captureOne } from "@rallly/test-helpers";
import { load } from "cheerio";
import { NewPollPage } from "./new-poll-page";
import type { PollPage } from "./poll-page";
import { createUserInDb, loginWithEmail } from "./test-utils";

test.describe(() => {
  const hostEmail = `vote-and-comment-${randomUUID()}@example.com`;
  let page: Page;
  let pollPage: PollPage;
  let editSubmissionUrl: string;

  test.beforeAll(async ({ browser }) => {
    // A context made here does not inherit the config's permissions, and
    // the copy tests read the clipboard back.
    const context = await browser.newContext({
      permissions: ["clipboard-read"],
    });
    page = await context.newPage();
    await createUserInDb({ email: hostEmail, name: "Vote Host" });
    await loginWithEmail(page, { email: hostEmail });

    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    pollPage = await newPollPage.create({ name: "Monthly Meetup" });
  });

  test.afterAll(async () => {
    await page?.context().close();
    await prisma.user.deleteMany({ where: { email: hostEmail } });
  });

  test("copy participant link", async () => {
    const inviteLink = await pollPage.copyInviteLink();
    expect(inviteLink).toMatch(/\/invite\/[a-zA-Z0-9]+/);
  });

  test("should be able to vote with an email", async () => {
    const invitePage = await pollPage.gotoInvitePage();

    await invitePage.addParticipant("Anne", "test@example.com");

    const { email } = await captureOne("test@example.com");

    expect(email.Subject).toBe("Thanks for responding to Monthly Meetup");

    const $ = load(email.HTML);
    const href = $("#editSubmissionUrl").attr("href");

    if (!href) {
      throw new Error("Could not get edit submission link from email");
    }

    editSubmissionUrl = href;
  });

  test("should be able to edit submission", async ({ page: newPage }) => {
    await newPage.goto(editSubmissionUrl);
    await expect(newPage.getByRole("region", { name: "Status" })).toContainText(
      "Anne",
      { timeout: 10000 },
    );
    // Only a response that can still be changed can be renamed.
    await expect(
      newPage.getByRole("region", { name: "Status" }).getByRole("button", {
        name: "Change name",
      }),
    ).toBeVisible();
  });

  // The host copies the same link the confirmation email carried, so a
  // respondent who left no email can still be handed edit access.
  test("host copies the participant's edit link", async () => {
    await page.goto(`/polls/${pollPage.pollId}`);
    await page.getByRole("button", { name: "Actions for Anne" }).click();
    await page.getByRole("menuitem", { name: "Copy edit link" }).click();
    await expect(page.getByText("Edit link for Anne copied")).toBeVisible();
    expect(await page.evaluate("navigator.clipboard.readText()")).toBe(
      editSubmissionUrl,
    );
  });
});
