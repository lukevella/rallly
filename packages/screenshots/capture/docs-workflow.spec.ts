import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { deleteAllMessages, loginWithEmail } from "@rallly/test-helpers";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import { customAlphabet } from "nanoid";
import { docsImagePath } from "./helpers";

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * The screenshots in docs/workflow (create, invite, finalize) and
 * docs/administrators/editing-a-meeting-poll.mdx, taken as a Pro organizer
 * walking one poll from creation to a final date.
 */

const timeZone = "America/New_York";
// Shaped like a real invite link id, since the poll page shows it.
const pollId = "Kq7xN2pLw9Rt";
const organizer = {
  id: "docs-workflow-user",
  email: "docs-workflow@rallly.co",
  name: "Jessie Smith",
};
const spaceId = "docs-workflow-space";

// Monday of next month's second week, so every slot sits in one month and
// one calendar week.
const base = (() => {
  let date = dayjs()
    .tz(timeZone)
    .add(1, "month")
    .startOf("month")
    .add(7, "day");
  while (date.day() !== 1) {
    date = date.add(1, "day");
  }
  return date;
})();

// Mirrors generateAccessToken in apps/web/src/features/poll/utils.ts, which
// this package cannot import. Participant.token has no DB default.
const generateAccessToken = customAlphabet(
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  32,
);

test.use({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  timezoneId: timeZone,
});

// Dev routes compile on first hit.
test.describe.configure({ mode: "serial", timeout: 240_000 });

async function deleteOrganizer() {
  // Cascades through the space and its polls.
  await prisma.user.delete({ where: { id: organizer.id } }).catch(() => {});
}

test.beforeAll(async () => {
  await deleteAllMessages();
  await deleteOrganizer();

  await prisma.user.create({
    data: {
      ...organizer,
      emailVerified: true,
      timeZone,
      weekStart: 1,
      spaces: { create: { id: spaceId, name: "Personal", tier: "pro" } },
      memberOf: {
        create: { id: `${spaceId}-member`, spaceId, role: "ADMIN" },
      },
    },
  });

  // Built from a wall clock string: dayjs keeps the original offset across
  // date arithmetic, which is wrong on the other side of a DST change.
  const slot = (day: number) => ({
    startTime: dayjs
      .tz(`${base.add(day, "day").format("YYYY-MM-DD")} 12:00`, timeZone)
      .toDate(),
    duration: 60,
  });

  const participants = [
    { name: "Emma Davis", email: "emma@example.com" },
    { name: "Liam Nguyen", email: "liam@example.com" },
    { name: "Olivia Brown", email: "olivia@example.com" },
  ];

  const poll = await prisma.poll.create({
    data: {
      id: pollId,
      title: "Monthly Meetup",
      description: "Hey everyone, please choose the dates that work for you!",
      location: "Joe's Coffee Shop",
      userId: organizer.id,
      spaceId,
      status: "open",
      timeZone,
      options: { create: [slot(0), slot(1), slot(2), slot(3)] },
      participants: {
        create: participants.map((participant) => ({
          ...participant,
          token: generateAccessToken(),
        })),
      },
    },
    include: {
      options: { orderBy: { startTime: "asc" } },
      participants: true,
    },
  });

  const votes: Record<string, ("yes" | "no" | "ifNeedBe")[]> = {
    "Emma Davis": ["yes", "no", "yes", "yes"],
    "Liam Nguyen": ["ifNeedBe", "yes", "no", "yes"],
    "Olivia Brown": ["yes", "yes", "ifNeedBe", "yes"],
  };

  await prisma.vote.createMany({
    data: poll.participants.flatMap((participant) =>
      poll.options.map((option, i) => ({
        optionId: option.id,
        participantId: participant.id,
        pollId: poll.id,
        type: votes[participant.name]?.[i] ?? "yes",
      })),
    ),
  });

  const emma = poll.participants.find((p) => p.name === "Emma Davis");
  await prisma.pollInvite.createMany({
    data: [
      {
        pollId,
        email: "emma@example.com",
        token: generateAccessToken(),
        openedAt: new Date(),
        participantId: emma?.id,
      },
      {
        pollId,
        email: "michael@example.com",
        token: generateAccessToken(),
        openedAt: new Date(),
      },
      {
        pollId,
        email: "priya@example.com",
        token: generateAccessToken(),
      },
    ],
  });

  // An earlier poll, so the invite dialog has people to suggest.
  await prisma.poll.create({
    data: {
      id: "docs-workflow-past",
      title: "Summer Picnic",
      userId: organizer.id,
      spaceId,
      status: "closed",
      timeZone,
      participants: {
        create: [
          { name: "Noah Martin", email: "noah@example.com" },
          { name: "Sofia Rossi", email: "sofia@example.com" },
          { name: "Lucas Meyer", email: "lucas@example.com" },
          { name: "Hannah Clark", email: "hannah@example.com" },
          { name: "Chloe Bennett", email: "chloe@example.com" },
        ].map((participant) => ({
          ...participant,
          token: generateAccessToken(),
        })),
      },
    },
  });
});

test.afterAll(deleteOrganizer);

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
}

// Invite links read as production rather than the dev server, with or
// without the protocol the page shows them with.
async function showProductionUrls(page: Page) {
  await page.evaluate((origin) => {
    const host = new URL(origin).host;
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeValue?.includes(host)) {
        node.nodeValue = node.nodeValue
          .replaceAll(origin, "https://app.rallly.co")
          .replaceAll(host, "app.rallly.co");
      }
    }
  }, new URL(page.url()).origin);
}

// A dialog animates in, so its box is only final once two reads agree.
async function settledDialog(locator: Locator) {
  await locator.waitFor();
  let previous = "";
  await expect
    .poll(
      async () => {
        const current = JSON.stringify(await locator.boundingBox());
        const settled = current === previous;
        previous = current;
        return settled;
      },
      { intervals: [150] },
    )
    .toBe(true);
}

// The floating create bar is marked once so it can be found again while
// hidden, when it no longer has an accessible role.
async function setCreateBarVisibility(
  page: Page,
  visibility: "hidden" | "visible",
) {
  await page.evaluate((value) => {
    let bar = document.querySelector<HTMLElement>("[data-docs-create-bar]");
    if (!bar) {
      const button = Array.from(document.querySelectorAll("button")).find(
        (el) => el.textContent?.trim() === "Create poll",
      );
      let el: HTMLElement | null = button ?? null;
      while (
        el &&
        !["fixed", "sticky"].includes(getComputedStyle(el).position)
      ) {
        el = el.parentElement;
      }
      if (!el) throw new Error("create bar not found");
      el.dataset.docsCreateBar = "";
      bar = el;
    }
    bar.style.visibility = value;
  }, visibility);
}

async function captureCard(page: Page, card: Locator, name: string) {
  await settle(page);
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await card.boundingBox();
  if (!box) throw new Error("card not visible");
  await page.screenshot({ path: docsImagePath(name), clip: box });
}

test("create a poll", async ({ page }) => {
  await deleteAllMessages();
  await loginWithEmail(page, { email: organizer.email });
  await page.goto("/new");
  await page.getByLabel("Title").fill("Monthly Meetup");

  // "Add location" is a menu when the organizer can add a video call and a
  // plain button otherwise; either way the address field appears after.
  const locationField = page.getByLabel("Location", { exact: true });
  await expect(async () => {
    await page
      .getByRole("button", { name: "Add location" })
      .click({ timeout: 2000 });
    const addressItem = page.getByRole("menuitem", { name: "Address" });
    await addressItem.or(locationField).first().waitFor({ timeout: 2000 });
    if (await addressItem.isVisible()) {
      await addressItem.click();
    }
    await expect(locationField).toBeVisible({ timeout: 2000 });
  }).toPass();
  await locationField.fill("Joe's Coffee Shop");

  await page.getByRole("button", { name: "Add description" }).click();
  await page.locator('[contenteditable="true"]').click();
  await page.keyboard.type(
    "Hey everyone, please choose the dates that work for you!",
  );
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    for (const el of document.querySelectorAll("*")) {
      el.scrollTop = 0;
    }
    window.scrollTo(0, 0);
  });
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/new-poll-page") });

  await page.getByRole("button", { name: "Next month" }).click();
  for (let day = 0; day < 4; day++) {
    await page
      .getByRole("button", {
        name: String(base.add(day, "day").date()),
        exact: true,
      })
      .click();
  }
  await page.getByText("Add time option").first().waitFor();

  // The floating create bar would sit over the calendar card.
  await setCreateBarVisibility(page, "hidden");
  const card = page
    .locator("#create-poll > div > div")
    .filter({ hasText: "Times are in" });
  await captureCard(page, card, "workflow/month-view");

  await page.getByRole("tab", { name: "Week view" }).click();
  await expect(page.getByText("Add time option").first()).toBeHidden();
  await captureCard(page, card, "workflow/week-view");
  await setCreateBarVisibility(page, "visible");

  await page.getByRole("button", { name: "Create poll" }).click();
  await page.waitForURL(/\/polls\/[^/]+$/);
  await page
    .getByRole("button", { name: "Copy invite link" })
    .first()
    .waitFor();
  // The router's loading bar fades out after the page has painted.
  await page.waitForTimeout(1000);
  await settle(page);
  await showProductionUrls(page);
  await page.screenshot({ path: docsImagePath("workflow/poll-created") });
});

test("invite participants", async ({ page, browser }) => {
  // A guest, so the invite page shows no organizer header.
  const guest = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    timezoneId: timeZone,
  });
  const guestPage = await guest.newPage();
  await guestPage.goto(`/invite/${pollId}`);
  await guestPage.getByRole("heading", { name: "Monthly Meetup" }).waitFor();
  // Each option is a group of radios named by its date and time. A mouse
  // click on a radio shrinks it away, so answer the way a keyboard does.
  const options = guestPage
    .getByRole("main")
    .locator("fieldset:has(input[type=radio])");
  await options.first().waitFor();
  const answer = async (index: number, name: string) => {
    await options.nth(index).getByRole("radio", { name, exact: true }).focus();
    await guestPage.keyboard.press("Space");
  };
  await answer(0, "Yes");
  await answer(1, "If need be");
  await answer(3, "Yes");
  await guestPage.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await settle(guestPage);
  // Vote changes animate.
  await guestPage.waitForTimeout(600);
  await guestPage.screenshot({ path: docsImagePath("workflow/voting") });
  await guest.close();

  await deleteAllMessages();
  await loginWithEmail(page, { email: organizer.email });
  await page.goto(`/polls/${pollId}`);
  await page.getByText("Olivia Brown").first().waitFor();
  await settle(page);
  await showProductionUrls(page);
  await page.screenshot({ path: docsImagePath("workflow/poll-overview") });

  // The tile at the top; the Invitees section has a button of the same name.
  await page.getByRole("button", { name: "Invite by email" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Invite by email" });
  await settledDialog(dialog);
  const field = dialog.getByLabel("Email addresses");
  await field.click();
  await page.getByRole("option", { name: /Lucas Meyer/ }).waitFor();
  await settle(page);
  // The list fades in.
  await page.waitForTimeout(300);
  await page.screenshot({ path: docsImagePath("workflow/invite-suggestions") });

  await field.fill("so");
  await page.getByRole("option", { name: /Sofia Rossi/ }).click();
  await field.fill("no");
  await page.getByRole("option", { name: /Noah Martin/ }).click();
  await field.fill("daniel@example.com");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Send 3 invites" }).waitFor();

  // By text: the open suggestions hide the dialog from the accessibility tree.
  await page
    .locator("[data-slot=dialog-title]")
    .filter({ hasText: "Invite by email" })
    .click();
  await expect(page.getByRole("option")).toHaveCount(0);
  await settledDialog(dialog);
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/invite-by-email") });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  // A one-off notice for hosts used to the old page.
  await page.getByRole("button", { name: "Hide", exact: true }).click();
  await page.getByRole("button", { name: "View all invitees" }).click();
  const sheet = page.getByRole("dialog", { name: "Invitees" });
  await sheet.getByText("priya@example.com").waitFor();
  await settledDialog(sheet);
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/invitees") });
});

test("edit a poll", async ({ page }) => {
  await deleteAllMessages();
  await loginWithEmail(page, { email: organizer.email });
  await page.goto(`/polls/${pollId}`);
  await page.getByText("Olivia Brown").first().waitFor();
  await page.getByRole("button", { name: "Poll options" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).waitFor();
  await showProductionUrls(page);
  await page.waitForTimeout(300);
  await page.screenshot({
    path: docsImagePath("administrators/edit-poll-menu"),
  });

  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Save changes" }).waitFor();
  await settle(page);
  await page.screenshot({
    path: docsImagePath("administrators/edit-poll-page"),
  });
});

test("finalize", async ({ page, browser }) => {
  await deleteAllMessages();
  await loginWithEmail(page, { email: organizer.email });
  await page.goto(`/polls/${pollId}/results`);
  // Each row's pick button is named after its date.
  const pick = page
    .getByRole("button", {
      name: new RegExp(`^Pick .*${base.format("MMMM D")}\\b`),
    })
    .first();
  await pick.waitFor();
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/results") });

  await pick.click();
  // The dialog takes each step's title as its name.
  const dialog = page.getByRole("dialog");
  await page.getByRole("dialog", { name: "Choose who to notify" }).waitFor();
  await settledDialog(dialog);
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/finalize-notify") });

  await dialog.getByRole("button", { name: "Next" }).click();
  await page.getByRole("dialog", { name: "Review and finalize" }).waitFor();
  await settledDialog(dialog);
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/finalize-summary") });

  await dialog.getByRole("button", { name: /^Finalize/ }).click();
  await dialog.getByRole("button", { name: "Back to poll" }).click();
  await page.getByText("Scheduled for", { exact: false }).first().waitFor();

  // What participants see once the date is set.
  const guest = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    timezoneId: timeZone,
  });
  const guestPage = await guest.newPage();
  await guestPage.goto(`/invite/${pollId}`);
  await guestPage
    .getByRole("button", { name: "Add to calendar" })
    .first()
    .waitFor();
  await settle(guestPage);
  await guestPage.screenshot({ path: docsImagePath("workflow/finalized") });
  await guest.close();
});
