import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { updatePoll } from "@/features/poll/mutations";
import { Database } from "@/lib/effect/db";
import { EditOptionsPage } from "./edit-options-page";
import { NewPollPage } from "./new-poll-page";
import { createUserInDb, fromNow, loginWithEmail } from "./test-utils";

/**
 * Signs in a new host in `page` and creates a poll with a response from Mark,
 * then opens the editor from the poll's menu.
 */
async function openEditorWithVotes(
  page: Page,
  poll: Parameters<NewPollPage["create"]>[0],
) {
  const email = `edit-options-${randomUUID()}@example.com`;
  await createUserInDb({ email, name: "Edit Host" });
  await loginWithEmail(page, { email });

  const newPollPage = new NewPollPage(page);
  await newPollPage.goto();
  await newPollPage.create(poll);
  const pollId = page.url().match(/\/polls\/([^/?#]+)/)?.[1];
  if (!pollId) throw new Error("No poll id");

  const options = await prisma.option.findMany({
    where: { pollId },
    orderBy: { startTime: "asc" },
    select: { id: true },
  });
  await prisma.participant.create({
    data: {
      name: "Mark",
      locale: "en",
      token: randomUUID(),
      pollId,
      votes: {
        create: options.map((option, i) => ({
          pollId,
          optionId: option.id,
          type: i === 0 || i === 2 ? ("yes" as const) : ("no" as const),
        })),
      },
    },
  });

  await page.reload();
  await page.getByRole("button", { name: "Poll options" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.waitForURL(`**/poll/${pollId}/edit`);
  return { email, pollId };
}

test("a guest who opens the edit page goes to login", async ({ page }) => {
  const newPollPage = new NewPollPage(page);
  await newPollPage.goto();
  const title = `Guest edit ${randomUUID()}`;
  await newPollPage.create({ name: title });
  const { id } = await prisma.poll.findFirstOrThrow({ where: { title } });

  await page.goto(`/poll/${id}/edit`);
  await expect(page).toHaveURL(
    `/login?redirectTo=${encodeURIComponent(`/poll/${id}/edit`)}`,
  );

  await prisma.poll.deleteMany({ where: { id } });
});

test.describe("edit options", () => {
  test("should show warning when deleting options with votes in them", async ({
    page,
  }) => {
    const { email, pollId } = await openEditorWithVotes(page, {
      name: "Monthly Meetup",
    });
    // Polls default to timed options. Selecting all-day replaces the voted
    // time options with date options, which deletes the options that have votes.
    await new EditOptionsPage(page).selectAllDay();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator('text="Are you sure?"')).toBeVisible();
    await page.click("text='Delete'");
    await expect(page).toHaveURL(new RegExp(`/polls/${pollId}$`));

    await prisma.user.deleteMany({ where: { email } });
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
    const { email, pollId } = await openEditorWithVotes(page, {
      name: title,
      disableTimeZoneConversion: true,
    });

    const before = await loadPoll();
    expect(before.displayTimeZone).toBe("Europe/London");
    expect(before.votes.length).toBeGreaterThan(0);

    const picker = page.getByRole("dialog", { name: "Time zone" });
    const search = picker.getByPlaceholder("Search city…");

    await page
      .getByRole("button", {
        name: "London time. Change time zone",
      })
      .click();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(
      page.getByRole("button", {
        name: "London time. Change time zone",
      }),
    ).toBeFocused();

    await page
      .getByRole("button", {
        name: "London time. Change time zone",
      })
      .click();
    await search.fill("Madrid");
    await picker.getByRole("option", { name: /Madrid/ }).click();
    await expect(picker).toBeHidden();
    await expect(
      page.getByRole("button", {
        name: "Madrid time. Change time zone",
      }),
    ).toBeFocused();
    await expect(
      page.getByRole("switch", { name: "Automatic time zone conversion" }),
    ).not.toBeChecked();

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Are you sure?")).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/polls/${pollId}$`));

    await expect(async () => {
      const after = await loadPoll();
      expect(after.displayTimeZone).toBe("Europe/Madrid");
      expect(after.options).toEqual(before.options);
      expect(after.votes).toHaveLength(before.votes.length);
    }).toPass();

    await prisma.user.deleteMany({ where: { email } });
    await context.close();
  });
});

test.describe("floating poll time zone", () => {
  const hostEmail = "floating-zone-host@rallly.co";
  const votedPollId = "floating-zone-voted-poll";
  const unvotedPollId = "floating-zone-unvoted-poll";
  let page: Page;

  const cleanup = async () => {
    await prisma.poll.deleteMany({
      where: { id: { in: [votedPollId, unvotedPollId] } },
    });
    await prisma.user.deleteMany({ where: { email: hostEmail } });
  };

  const loadPoll = (id: string) =>
    prisma.poll.findUniqueOrThrow({
      where: { id },
      select: {
        timeZone: true,
        floating: true,
        options: {
          select: { id: true, startTime: true, duration: true },
          orderBy: { startTime: "asc" },
        },
        votes: { select: { id: true, optionId: true, type: true } },
      },
    });

  test.beforeAll(async ({ browser }) => {
    await cleanup();
    const user = await createUserInDb({
      email: hostEmail,
      name: "Floating Zone Host",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    const startTime = fromNow({ days: 10, startOfHour: true });
    for (const id of [votedPollId, unvotedPollId]) {
      await prisma.poll.create({
        data: {
          id,
          title: `Floating zone ${id}`,
          kind: "time",
          userId: user.id,
          spaceId: space.id,
          timeZone: null,
          displayTimeZone: null,
          floating: true,
          options: { create: { startTime, duration: 60 } },
        },
      });
    }
    const voted = await loadPoll(votedPollId);
    await prisma.participant.create({
      data: {
        name: "Alice",
        locale: "en",
        token: `${votedPollId}-token-${Date.now()}`,
        pollId: votedPollId,
        votes: {
          create: {
            optionId: voted.options[0].id,
            pollId: votedPollId,
            type: "yes",
          },
        },
      },
    });

    const context = await browser.newContext({ timezoneId: "Europe/London" });
    page = await context.newPage();
    await loginWithEmail(page, { email: hostEmail });
  });

  test.afterAll(async () => {
    await page?.context().close();
    await cleanup();
  });

  test("the server refuses a zone for a floating poll with votes", async () => {
    const before = await loadPoll(votedPollId);
    expect(before.votes).toHaveLength(1);

    const host = await prisma.user.findUniqueOrThrow({
      where: { email: hostEmail },
      select: { id: true },
    });
    expect(
      await Effect.runPromise(
        updatePoll({
          userId: host.id,
          input: { pollId: votedPollId, timeZone: "Europe/London" },
        }).pipe(Effect.provide(Database.layer(() => prisma))),
      ),
    ).toEqual({ ok: false, error: { code: "TIME_ZONE_LOCKED_BY_VOTES" } });

    const after = await loadPoll(votedPollId);
    expect(after).toEqual(before);
    expect(after.floating).toBe(true);
    expect(after.timeZone).toBeNull();
  });

  test("setting a zone moves focus to the time zone picker", async () => {
    await page.goto(`/poll/${unvotedPollId}/edit`);
    const setZone = page.getByRole("button", { name: "Set a time zone" });
    await setZone.click();
    await expect(
      page.getByRole("button", {
        name: "London time. Change time zone",
      }),
    ).toBeFocused();
  });
});
