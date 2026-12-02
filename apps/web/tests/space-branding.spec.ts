import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createTestPoll, createUserInDb } from "./test-utils";

const HOST_EMAIL = "space-branding-host@rallly.co";
const POLL_ID = "space-branding-poll";
const STORED_COLOR = "#dc2626";

async function readPrimaryVar(page: Page) {
  await page.goto(`/invite/${POLL_ID}`);
  await expect(
    page.getByRole("heading", { name: "Space branding poll" }),
  ).toBeVisible();
  return page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--primary"),
  );
}

test.describe("space branding on the invite page", () => {
  let spaceId: string;
  let defaultPrimary: string;

  test.beforeAll(async ({ browser }) => {
    await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
    const host = await createUserInDb({
      email: HOST_EMAIL,
      name: "Space branding host",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: host.id },
    });
    spaceId = space.id;
    await createTestPoll({
      id: POLL_ID,
      title: "Space branding poll",
      userId: host.id,
      spaceId,
      updatedAt: new Date(),
      hasFutureOptions: true,
    });

    const page = await browser.newPage();
    defaultPrimary = await readPrimaryVar(page);
    await page.close();
  });

  test.afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
  });

  test("pro space with branding on renders its colour", async ({ page }) => {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "pro", showBranding: true, primaryColor: STORED_COLOR },
    });

    expect(await readPrimaryVar(page)).not.toBe(defaultPrimary);
  });

  test("hobby space with a stored colour renders the default primary", async ({
    page,
  }) => {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "hobby", showBranding: true, primaryColor: STORED_COLOR },
    });

    expect(await readPrimaryVar(page)).toBe(defaultPrimary);
  });

  test("pro space with attribution removed hides the footer credit", async ({
    page,
  }) => {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "pro", hideAttribution: true },
    });

    await readPrimaryVar(page);
    await expect(page.getByRole("link", { name: /^Powered by/ })).toBeHidden();
  });

  test("hobby space with attribution removed still shows the footer credit", async ({
    page,
  }) => {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "hobby", hideAttribution: true },
    });

    await readPrimaryVar(page);
    await expect(page.getByRole("link", { name: /^Powered by/ })).toBeVisible();
  });

  test("the footer credit stays inside the page's own scroll container", async ({
    page,
  }) => {
    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "hobby", hideAttribution: false },
    });

    // Short enough that the footer lands below the fold of the page's
    // scroller, where a badly anchored descendant would extend the document
    // instead and give the page a second scrollbar.
    await page.setViewportSize({ width: 1280, height: 400 });
    await readPrimaryVar(page);
    await expect(
      page.getByRole("link", { name: /^Powered by/ }),
    ).toBeAttached();

    const documentOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        document.documentElement.clientHeight,
    );
    expect(documentOverflow).toBe(0);
  });

  test("the vote view offers a poll of their own unless attribution is removed", async ({
    browser,
  }) => {
    const respond = async () => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`/invite/${POLL_ID}`);
      await page
        .getByRole("radio", { name: "Yes", exact: true })
        .first()
        .focus();
      await page.keyboard.press("Space");
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByLabel("Name").fill("Prompt Check");
      await page.getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByText("Thanks, Prompt Check")).toBeVisible();
      return { context, prompt: page.getByRole("link", { name: /own/ }) };
    };

    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "pro", hideAttribution: true },
    });
    const hidden = await respond();
    await expect(hidden.prompt).toHaveCount(0);
    await hidden.context.close();

    await prisma.space.update({
      where: { id: spaceId },
      data: { tier: "hobby" },
    });
    const shown = await respond();
    await expect(shown.prompt).toBeVisible();
    await shown.context.close();
  });
});
