import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { NewPollPage } from "./new-poll-page";

// Markup and ICU braces, so the title only shows right when it is rendered as
// text rather than interpolated into the translation.
const title = "Q1 <Team> & {lunch}";

const usualDescription = "Log in to your account or create a new one";

function loginPath(pollId: string) {
  return `/login?redirectTo=${encodeURIComponent(`/polls/${pollId}`)}`;
}

async function createGuestPoll(page: Page) {
  const newPollPage = new NewPollPage(page);
  await newPollPage.goto();
  const { pollId } = await newPollPage.create({ name: title });
  return pollId;
}

// After a page load, React briefly keeps a second hidden copy of the streamed
// page content in a staging <div hidden> under <body>. Wait for the live copy
// first, then for the staging copy to go: a duplicate that stays still fails.
async function expectShownOnce(page: Page, text: string) {
  await expect(page.locator("#main-content").getByText(text)).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(1);
}

test.describe("guest poll login", () => {
  test.afterEach(async () => {
    await prisma.poll.deleteMany({ where: { title } });
  });

  test("the login page names the guest's own poll", async ({ page }) => {
    const pollId = await createGuestPoll(page);

    await page.goto(loginPath(pollId));
    await expectShownOnce(
      page,
      `Log in or create an account to manage ${title}. All polls you created as a guest in this browser will be added to your current space.`,
    );
    await expect(page.getByText(usualDescription)).toHaveCount(0);

    // Not a path to one poll, so there is no poll to name.
    await page.goto(`${loginPath(pollId)}&redirectTo=%2Fpolls`);
    await expectShownOnce(page, usualDescription);
  });

  // The page lists the guest's recent polls by age. A mismatch with the server
  // makes React rebuild the page, dropping what was typed before then.
  test("a clock ahead of the server does not break hydration", async ({
    page,
  }) => {
    const pollId = await createGuestPoll(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.clock.install({ time: Date.now() + 5 * 60 * 1000 });
    await page.goto(loginPath(pollId));
    await expect(
      page.getByRole("link", { name: /Created 5 minutes ago/ }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a long title without spaces does not widen the page", async ({
    page,
  }) => {
    const pollId = await createGuestPoll(page);
    const longTitle = "Q".repeat(120);
    await prisma.poll.update({
      where: { id: pollId },
      data: { title: longTitle },
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(loginPath(pollId));
    await expectShownOnce(page, `to manage ${longTitle}.`);
    const overflow = await page.evaluate(
      "document.documentElement.scrollWidth - window.innerWidth",
    );
    await prisma.poll.deleteMany({ where: { id: pollId } });
    expect(overflow).toBe(0);
  });

  test("an old link sends the guest to login", async ({ page }) => {
    const pollId = await createGuestPoll(page);

    await page.goto(`/poll/${pollId}`);
    await expect(page).toHaveURL(loginPath(pollId));
    await expectShownOnce(page, `to manage ${title}.`);
  });

  test("an old link sends a stranger to the invite page", async ({
    page,
    browser,
  }) => {
    const pollId = await createGuestPoll(page);
    const context = await browser.newContext();
    const stranger = await context.newPage();

    await stranger.goto(`/poll/${pollId}`);
    await expect(stranger).toHaveURL(new RegExp(`/invite/${pollId}$`));

    await context.close();
  });

  test("an old link to a deleted poll is not found", async ({ page }) => {
    const pollId = await createGuestPoll(page);
    await prisma.poll.update({
      where: { id: pollId },
      data: { deleted: true, deletedAt: new Date() },
    });

    await page.goto(`/poll/${pollId}`);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/poll/${pollId}$`));
  });

  test("another visitor sees the usual login page", async ({
    page,
    browser,
  }) => {
    const pollId = await createGuestPoll(page);
    const context = await browser.newContext();
    const visitor = await context.newPage();

    await visitor.goto(loginPath(pollId));
    await expectShownOnce(visitor, usualDescription);
    await expect(visitor.getByText(title)).toHaveCount(0);

    await context.close();
  });
});
