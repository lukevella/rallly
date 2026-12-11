import { randomUUID } from "node:crypto";
import type { Browser } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { NewPollPage } from "./new-poll-page";
import { createUserInDb, loginWithEmail } from "./test-utils";

async function createGuestPoll(browser: Browser, recoveryEmail: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const newPollPage = new NewPollPage(page);
  await newPollPage.goto();
  await newPollPage.create({ name: "Recoverable poll", recoveryEmail });
  const pollId = page.url().match(/\/poll\/([^/?]+)/)?.[1];
  if (!pollId) throw new Error("No poll id");
  return { context, page, pollId };
}

async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithEmail(page, { email });
  return { context, page };
}

test.describe("guest poll recovery", () => {
  test("a guest must give an email to create a poll", async ({ page }) => {
    await page.goto("/new");
    await page.getByLabel(/title|event/i).fill("Email required");
    await page.getByTitle("Next month").click();
    await page.getByText("5", { exact: true }).first().click();
    await page.getByRole("button", { name: /^create poll$/i }).click();
    await expect(page.getByText("“Recovery email” is required")).toBeVisible();

    await page
      .getByLabel("Recovery email")
      .fill(" Guest.Organizer@Example.com ");
    await page.getByRole("button", { name: /^create poll$/i }).click();
    const dialog = page.getByRole("dialog", { name: "Poll created" });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    const inviteLink = await dialog
      .getByText(/\/invite\/[^/?\s]+$/)
      .textContent();
    const pollId = inviteLink?.trim().split("/").pop() ?? "";

    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect(poll.recoveryEmail).toBe("guest.organizer@example.com");
    await prisma.poll.deleteMany({ where: { id: pollId } });
  });

  test("a signed in user is not asked for an email", async ({ page }) => {
    const email = `recovery-signed-in-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Signed In Host" });
    await loginWithEmail(page, { email });
    await new NewPollPage(page).goto();
    await expect(page.getByLabel(/title|event/i)).toBeVisible();
    await expect(page.getByLabel("Recovery email")).toHaveCount(0);
    await prisma.user.deleteMany({ where: { email } });
  });

  test("the organizer can add a guest poll to their account from another browser", async ({
    browser,
  }) => {
    const email = `recover-${randomUUID()}@example.com`;
    const user = await createUserInDb({ email, name: "Recovering Host" });
    // Typed differently at creation than the account's address.
    const guest = await createGuestPoll(browser, ` ${email.toUpperCase()} `);
    const host = await signedIn(browser, email);

    await host.page.goto(`/invite/${guest.pollId}`);
    const bar = host.page.getByRole("complementary", { name: "Manage access" });
    await expect(bar.getByText("You have manage access")).toBeVisible();
    await bar.getByRole("button", { name: "Add to your account" }).click();
    await expect(host.page).toHaveURL(new RegExp(`/polls/${guest.pollId}$`));

    const poll = await prisma.poll.findUniqueOrThrow({
      where: { id: guest.pollId },
    });
    expect(poll.userId).toBe(user.id);
    expect(poll.spaceId).not.toBeNull();

    // Claimed once, it is theirs: no offer to add it again.
    await host.page.goto(`/invite/${guest.pollId}`);
    await expect(bar.getByRole("link", { name: "Manage" })).toBeVisible();
    await expect(
      bar.getByRole("button", { name: "Add to your account" }),
    ).toHaveCount(0);

    await guest.context.close();
    await host.context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });

  test("someone signed in with a different email gets no bar", async ({
    browser,
  }) => {
    const email = `other-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Someone Else" });
    const guest = await createGuestPoll(
      browser,
      `owner-${randomUUID()}@example.com`,
    );
    const other = await signedIn(browser, email);

    await other.page.goto(`/invite/${guest.pollId}`);
    await expect(other.page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      other.page.getByRole("complementary", { name: "Manage access" }),
    ).toHaveCount(0);

    await guest.context.close();
    await other.context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });
});
