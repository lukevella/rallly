import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createUserInDb, fromNow } from "./test-utils";

const HOST_EMAIL = "event-registration-host@example.com";
const EVENT_ID = "event-registration-event";
// The dialog says "registered"; the page says "going" once it refreshes.
const REGISTERED = /You're (registered|going)/;

async function seedEvent(data: {
  registrationOpen?: boolean;
  capacity?: number;
}) {
  const host = await createUserInDb({ email: HOST_EMAIL, name: "Class Host" });
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: host.id },
  });
  await prisma.scheduledEvent.create({
    data: {
      id: EVENT_ID,
      uid: `${EVENT_ID}-uid`,
      userId: host.id,
      spaceId: space.id,
      title: "Pottery Workshop",
      timeZone: "Europe/London",
      start: fromNow({ days: 7, startOfHour: true }),
      end: fromNow({ days: 7, hours: 1, startOfHour: true }),
      ...data,
    },
  });
}

async function cleanup() {
  await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
}

async function fillForm(page: Page, email: string) {
  await page.goto(`/e/${EVENT_ID}`);
  await page.getByRole("button", { name: "Register" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Jessie Smith");
  await dialog.getByLabel("Email").fill(email);
}

async function submitForm(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Register" })
    .click();
}

function countAccepted() {
  return prisma.scheduledEventInvite.count({
    where: { scheduledEventId: EVENT_ID, status: "accepted" },
  });
}

test.describe("Event registration", () => {
  test.beforeEach(cleanup);
  test.afterAll(cleanup);

  test("is closed by default", async ({ page }) => {
    await seedEvent({});
    await page.goto(`/e/${EVENT_ID}`);
    await expect(page.getByText("Registration closed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Register" })).toHaveCount(0);
  });

  test("is refused when the host closes it while the form is open", async ({
    page,
  }) => {
    await seedEvent({ registrationOpen: true });
    await fillForm(page, "late@example.com");
    await prisma.scheduledEvent.update({
      where: { id: EVENT_ID },
      data: { registrationOpen: false },
    });
    await submitForm(page);
    await expect(page.getByText("Registration closed")).toBeVisible();
    expect(await countAccepted()).toBe(0);
  });

  test("does not count someone who declined towards the limit", async ({
    page,
  }) => {
    await seedEvent({ registrationOpen: true, capacity: 1 });
    await prisma.scheduledEventInvite.create({
      data: {
        uid: "event-registration-declined",
        token: "event-registration-declined",
        scheduledEventId: EVENT_ID,
        inviteeName: "Declined Invitee",
        inviteeEmail: "declined@example.com",
        status: "declined",
      },
    });
    await fillForm(page, "attendee@example.com");
    await submitForm(page);
    await expect(page.getByText(REGISTERED)).toBeVisible();
  });

  test("gives the last space to one of two people registering at once", async ({
    browser,
  }) => {
    await seedEvent({ registrationOpen: true, capacity: 1 });
    const pages = await Promise.all(
      ["first@example.com", "second@example.com"].map(async (email) => {
        const page = await (await browser.newContext()).newPage();
        await fillForm(page, email);
        return page;
      }),
    );

    // Holding the event's row keeps both registrations waiting on it at once,
    // so the race happens on every run.
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM scheduled_events WHERE id = ${EVENT_ID} FOR UPDATE`;
        await Promise.all(pages.map(submitForm));
        await expect
          .poll(async () => {
            const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
            `;
            return row.waiting;
          })
          .toBe(2);
      },
      { timeout: 20_000 },
    );

    const countShowing = async (text: RegExp) => {
      const visible = await Promise.all(
        pages.map((page) => page.getByText(text).isVisible()),
      );
      return visible.filter(Boolean).length;
    };
    // Whoever got the space can see "Event full" until their page refreshes,
    // so their confirmation is awaited first.
    await expect.poll(() => countShowing(REGISTERED)).toBe(1);
    await expect.poll(() => countShowing(/Event full/)).toBe(1);
    expect(await countAccepted()).toBe(1);

    await Promise.all(pages.map((page) => page.context().close()));
  });
});
