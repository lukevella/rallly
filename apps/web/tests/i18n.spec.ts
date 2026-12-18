import test, { expect } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createTestPoll, createUserInDb, loginWithEmail } from "./test-utils";

test("should show correct language if supported", async ({ browser }) => {
  const context = await browser.newContext({ locale: "de" });
  const page = await context.newPage();
  // Locale-sensitive Intl formatting must not differ between the server and
  // the browser — a mismatch makes React throw away the server HTML.
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => {
    if (error.message.includes("Hydration failed")) {
      hydrationErrors.push(error.message);
    }
  });
  await page.goto("/new");
  await expect(page.locator("text=Titel")).toBeVisible();
  // A pill only reacts to clicks once hydration is done, so a successful
  // selection proves the page hydrated before we assert on errors.
  await page.getByTestId("all-day-option").click();
  await expect(page.getByTestId("all-day-option")).toHaveAttribute(
    "data-checked",
    "",
  );
  expect(hydrationErrors).toEqual([]);
});

test("should default to english", async ({ browser }) => {
  const context = await browser.newContext({ locale: "mt" });
  const page = await context.newPage();
  await page.goto("/new");
  await expect(page.locator("text=Title")).toBeVisible();
});

test.describe("Changing the language", () => {
  const email = `language-${Date.now().toString(36)}@example.com`;
  let userId: string;

  test.beforeAll(async () => {
    const user = await createUserInDb({ email, name: "Language User" });
    userId = user.id;
  });

  test.afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
  });

  test("updates the settings page and the defaults that follow the language", async ({
    page,
  }) => {
    // No stored time format, so the form falls back to the language's own.
    await prisma.user.update({
      where: { id: userId },
      data: { timeFormat: null, locale: "en" },
    });
    await loginWithEmail(page, { email });
    await page.goto("/settings/preferences");
    await expect(page.getByLabel("Time format")).toContainText("12-hour");

    await page.getByLabel("Language").click();
    await page.getByRole("option", { name: "Deutsch" }).click();

    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByLabel("Sprache")).toContainText("Deutsch");
    await expect(page.getByLabel("Zeitformat")).toContainText("24 Stunden");

    // Pages reached without a reload follow the new language too.
    await page.getByRole("link", { name: "Profil" }).click();
    await expect(page).toHaveURL("/settings/profile");
    await expect(page).toHaveTitle(/Profil$/);
  });

  test("updates the invite page", async ({ page }) => {
    const poll = await createTestPoll({
      id: `language-poll-${Date.now().toString(36)}`,
      title: "Language poll",
      userId,
      updatedAt: new Date(),
    });
    await page.goto(`/invite/${poll.id}`);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("menuitem", { name: "Language" }).click();
    await page.getByRole("menuitemradio", { name: "Deutsch" }).click();

    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
  });
});
