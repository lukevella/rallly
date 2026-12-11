import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { loginWithEmail } from "@rallly/test-helpers";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);
dayjs.extend(timezone);

const timeZone = "Europe/London";

/**
 * The screenshots in docs/guide/recover-guest-poll.mdx: the recovery email
 * dialog a guest sees when creating a poll, and the invite page of a guest
 * poll before and after logging in with its recovery email. Nothing is
 * claimed, so the seeded poll stays a guest poll between runs.
 */

const pollId = "screenshot-recover-guest-poll";
const guestId = "screenshot-recover-guest";
// The seeded dev account, verified and with a space, logs in to recover.
const organizerEmail = "dev@rallly.co";

const docsImage = (name: string) =>
  path.join(__dirname, "../../../apps/docs/images/guide", `${name}.png`);

test.use({
  viewport: { width: 1182, height: 960 },
  deviceScaleFactor: 2,
  timezoneId: timeZone,
});

async function cleanUp() {
  await prisma.poll.deleteMany({ where: { id: pollId } });
  await prisma.user.deleteMany({ where: { id: guestId } });
}

test.beforeAll(async () => {
  await cleanUp();

  // Weekday evenings in next month's second week.
  const eighth = dayjs()
    .tz(timeZone)
    .add(1, "month")
    .startOf("month")
    .add(7, "day");
  const base = eighth.add((8 - eighth.day()) % 7, "day");
  const slot = (day: number) => ({
    startTime: base.add(day, "day").hour(19).minute(0).second(0).toDate(),
    duration: 120,
  });

  await prisma.user.create({
    data: {
      id: guestId,
      name: "Guest",
      email: `${guestId}@rallly.co`,
      isAnonymous: true,
    },
  });
  await prisma.poll.create({
    data: {
      id: pollId,
      title: "Book club",
      location: "The Corner Café",
      userId: guestId,
      status: "open",
      timeZone,
      recoveryEmail: organizerEmail,
      options: { create: [slot(1), slot(2), slot(3), slot(8)] },
    },
  });
});

test.afterAll(cleanUp);

// Waits for every finite animation and transition on the page to end, so a
// capture never lands mid slide or mid fade.
async function settle(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().endTime !==
            Number.POSITIVE_INFINITY,
        )
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );
}

async function openInvite(page: Page) {
  await page.goto(`/invite/${pollId}`);
  await page.locator("fieldset").first().waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(0, 0);
  await settle(page);
}

test("recovery email dialog", async ({ page }) => {
  await page.goto("/new");
  const title = page.getByLabel("Title");
  await title.waitFor();
  await page.waitForLoadState("networkidle");
  await title.fill("Book club");
  await page.getByTitle("Next month").click();
  for (const day of ["9", "10", "11"]) {
    await page.getByText(day, { exact: true }).first().click();
  }
  await page.getByRole("button", { name: /^create poll$/i }).click();
  const dialog = page.getByRole("dialog", { name: "Keep access to your poll" });
  await dialog.getByLabel("Recovery email").fill("alex@example.org");
  await settle(page);
  await page.screenshot({ path: docsImage("recover-guest-poll-email") });
});

test("invite page footer link", async ({ page }) => {
  await openInvite(page);
  await expect(
    page.getByRole("link", { name: "Organizer? Get access" }),
  ).toBeVisible();
  await page.screenshot({ path: docsImage("recover-guest-poll-link") });
});

test("add to your account", async ({ page }) => {
  await loginWithEmail(page, { email: organizerEmail });
  await openInvite(page);
  await expect(
    page.getByRole("button", { name: "Add to your account" }),
  ).toBeVisible();
  await page.screenshot({ path: docsImage("recover-guest-poll-claim") });
});
