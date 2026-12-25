import { randomUUID } from "node:crypto";
import type { Browser } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { getCode } from "@rallly/test-helpers";
import { NewPollPage } from "./new-poll-page";
import { createUserInDb, loginWithEmail } from "./test-utils";

async function createGuestPoll(browser: Browser, recoveryEmail: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const newPollPage = new NewPollPage(page);
  await newPollPage.goto();
  const { pollId } = await newPollPage.create({
    name: "Recoverable poll",
    recoveryEmail,
  });
  return { context, page, pollId };
}

async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithEmail(page, { email });
  return { context, page };
}

test.describe("guest poll recovery", () => {
  test("a guest gives a recovery email when creating a poll", async ({
    page,
  }) => {
    await page.goto("/new");
    // The form itself asks guests for nothing extra.
    await expect(page.getByLabel(/title|event/i)).toBeVisible();
    await expect(page.getByLabel("Recovery email")).toHaveCount(0);
    await page.getByLabel(/title|event/i).fill("Email required");
    await page.getByTitle("Next month").click();
    await page.getByText("5", { exact: true }).first().click();
    await page.getByRole("button", { name: /^create poll$/i }).click();

    const recovery = page.getByRole("dialog", {
      name: "Keep access to your poll",
    });
    await expect(recovery).toBeVisible();
    await recovery.getByRole("button", { name: "Create poll" }).click();
    const error = recovery.getByText("“Recovery email” is required");
    await expect(error).toBeVisible();
    const input = recovery.getByLabel("Recovery email");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAttribute("aria-required", "true");
    await expect(input).toHaveAttribute(
      "aria-describedby",
      (await error.getAttribute("id")) ?? "",
    );

    // The server's z.email() rejects this, so the dialog must too.
    await input.fill("jane/doe@example.com");
    await recovery.getByRole("button", { name: "Create poll" }).click();
    await expect(
      recovery.getByText("Please enter a valid email"),
    ).toBeVisible();

    await recovery
      .getByLabel("Recovery email")
      .fill(" Guest.Organizer@Example.com ");
    await recovery.getByRole("button", { name: "Create poll" }).click();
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
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: "No recovery email" });
    await expect(
      page.getByRole("dialog", { name: "Keep access to your poll" }),
    ).toHaveCount(0);
    const pollId = page.url().match(/\/polls\/([^/?#]+)/)?.[1];
    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect(poll.recoveryEmail).toBeNull();
    await prisma.poll.deleteMany({ where: { id: pollId } });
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

    // The poll's own page can't show it yet, and says where to get it back.
    await host.page.goto(`/polls/${guest.pollId}`);
    await expect(
      host.page.getByText(
        "If you created it as a guest, you can get it back there with your recovery email.",
      ),
    ).toBeVisible();
    await host.page.getByRole("link", { name: "Go to invite page" }).click();
    await expect(host.page).toHaveURL(new RegExp(`/invite/${guest.pollId}$`));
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

  test("the organizer recovers a guest poll through the footer link", async ({
    browser,
  }) => {
    const email = `footer-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Returning Host" });
    const guest = await createGuestPoll(browser, email);
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(`/invite/${guest.pollId}`);
    await page.getByRole("link", { name: "Organizer? Get access" }).click();
    await expect(page).toHaveURL(/\/login/);

    const nextScreen = page
      .getByRole("heading", { name: "Check your email" })
      .first();
    await expect(async () => {
      if (!(await nextScreen.isVisible())) {
        await page
          .getByPlaceholder("jessie.smith@example.com")
          .fill(email, { timeout: 5000 });
        await page
          .getByRole("button", { name: "Continue with email" })
          .click({ timeout: 5000 });
      }
      await nextScreen.waitFor({ timeout: 5000 });
    }).toPass();
    const code = await getCode(email);
    const codeInput = page.getByRole("textbox", { name: "Verification code" });
    await expect(async () => {
      if (new URL(page.url()).pathname.startsWith("/login")) {
        await codeInput.fill("", { timeout: 5000 });
        await codeInput.fill(code, { timeout: 5000 });
      }
      await page.waitForURL(`**/invite/${guest.pollId}`, { timeout: 5000 });
    }).toPass();

    await expect(
      page
        .getByRole("complementary", { name: "Manage access" })
        .getByRole("button", { name: "Add to your account" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Organizer? Get access" }),
    ).toHaveCount(0);

    await guest.context.close();
    await context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });

  test("a guest poll created without a recovery email has no link", async ({
    browser,
  }) => {
    const guest = await createGuestPoll(
      browser,
      `legacy-${randomUUID()}@example.com`,
    );
    await prisma.poll.update({
      where: { id: guest.pollId },
      data: { recoveryEmail: null },
    });
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(`/invite/${guest.pollId}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Organizer? Get access" }),
    ).toHaveCount(0);

    await guest.context.close();
    await context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
  });

  test("a poll in an account has no link", async ({ browser }) => {
    const email = `account-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Account Host" });
    const host = await signedIn(browser, email);
    const newPollPage = new NewPollPage(host.page);
    await newPollPage.goto();
    await newPollPage.create({ name: "Account poll" });
    const pollId = host.page.url().match(/\/polls\/([^/?#]+)/)?.[1];
    if (!pollId) throw new Error("No poll id");
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(`/invite/${pollId}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Organizer? Get access" }),
    ).toHaveCount(0);

    await host.context.close();
    await context.close();
    await prisma.poll.deleteMany({ where: { id: pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });

  test("claiming from a second tab after the first goes to the poll", async ({
    browser,
  }) => {
    const email = `two-tabs-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Two Tab Host" });
    const guest = await createGuestPoll(browser, email);
    const host = await signedIn(browser, email);
    const secondTab = await host.context.newPage();

    await host.page.goto(`/invite/${guest.pollId}`);
    await secondTab.goto(`/invite/${guest.pollId}`);
    const addButton = (page: typeof secondTab) =>
      page
        .getByRole("complementary", { name: "Manage access" })
        .getByRole("button", { name: "Add to your account" });

    await addButton(host.page).click();
    await expect(host.page).toHaveURL(new RegExp(`/polls/${guest.pollId}$`));
    await addButton(secondTab).click();
    await expect(secondTab).toHaveURL(new RegExp(`/polls/${guest.pollId}$`));

    await guest.context.close();
    await host.context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });

  test("a matching account with no space is not offered the claim", async ({
    browser,
  }) => {
    const email = `no-space-${randomUUID()}@example.com`;
    const user = await createUserInDb({ email, name: "Spaceless Host" });
    const guest = await createGuestPoll(browser, email);
    const host = await signedIn(browser, email);
    await prisma.space.deleteMany({ where: { ownerId: user.id } });

    await host.page.goto(`/invite/${guest.pollId}`);
    await expect(host.page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      host.page.getByRole("button", { name: "Add to your account" }),
    ).toHaveCount(0);

    await guest.context.close();
    await host.context.close();
    await prisma.poll.deleteMany({ where: { id: guest.pollId } });
    await prisma.user.deleteMany({ where: { email } });
  });
});
