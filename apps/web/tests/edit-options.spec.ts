import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { EditOptionsPage } from "./edit-options-page";
import { NewPollPage } from "./new-poll-page";

test.describe("edit options", () => {
  let page: Page;
  let editOptionsPage: EditOptionsPage;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const pollPage = await newPollPage.create({ name: "Monthly Meetup" });
    await pollPage.addParticipant("Mark");
    editOptionsPage = await pollPage.editOptions();
  });

  test("should show warning when deleting options with votes in them", async () => {
    // Polls default to timed options. Selecting all-day replaces the voted
    // time options with date options, which deletes the options that have votes.
    await editOptionsPage.selectAllDay();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator('text="Are you sure?"')).toBeVisible();
    await page.click("text='Delete'");
  });
});

test.describe("edit time zone", () => {
  const title = `Zone change ${Date.now()}`;

  const loadPoll = () =>
    prisma.poll.findFirstOrThrow({
      where: { title },
      select: {
        timeZone: true,
        displayTimeZone: true,
        options: {
          select: { id: true, startTime: true },
          orderBy: { startTime: "asc" },
        },
        votes: { select: { id: true } },
      },
    });

  test.afterAll(async () => {
    await prisma.poll.deleteMany({ where: { title } });
  });

  test("changing the time zone after votes keeps every vote", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      timezoneId: "Europe/London",
    });
    const page = await context.newPage();
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const pollPage = await newPollPage.create({
      name: title,
      pinTimeZone: "London time",
    });
    await pollPage.addParticipant("Mark");

    const before = await loadPoll();
    expect(before.displayTimeZone).toBe("Europe/London");
    expect(before.votes.length).toBeGreaterThan(0);

    await pollPage.editOptions();
    await expect(page.getByText("Times are in London time")).toBeVisible();
    const change = page.getByRole("button", { name: "Change", exact: true });
    const search = page.getByPlaceholder("Search time zone…");

    await change.click();
    await expect(page.getByText("Times are in London time")).toBeHidden();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(change).toBeFocused();

    await change.click();
    await search.fill("Madrid");
    await page.getByRole("option", { name: /Madrid/ }).click();
    await expect(page.getByText("Times are in Madrid time")).toBeVisible();
    await expect(change).toBeFocused();
    await expect(
      page.getByRole("radio", { name: "Madrid time" }),
    ).toBeChecked();

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Are you sure?")).toBeHidden();
    await expect(page).not.toHaveURL(/\/edit$/);

    await expect(async () => {
      const after = await loadPoll();
      expect(after.displayTimeZone).toBe("Europe/Madrid");
      expect(after.options).toEqual(before.options);
      expect(after.votes).toHaveLength(before.votes.length);
    }).toPass();

    await context.close();
  });
});
