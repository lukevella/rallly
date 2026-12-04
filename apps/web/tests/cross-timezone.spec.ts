import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createUserInDb, loginWithEmail } from "./test-utils";

/**
 * Cross-timezone rendering guarantees for the poll invite page and the
 * public event page:
 *
 * - Polls/events with a time zone are fixed instants: displayed times must
 *   shift between viewers in different zones.
 * - Floating (no zone) and all-day polls/events are wall times: displayed
 *   dates and times must be identical for every viewer.
 *
 * Both zones are deliberately non-whole-hour offsets (UTC+5:45 and UTC-2:30
 * in September) and neither matches a CI runner's zone, so a value that
 * leaks through the wrong zone can't accidentally format to the same string.
 */
const ZONE_A = "Asia/Kathmandu";
const ZONE_B = "America/St_Johns";

const HOST_EMAIL = "cross-tz-host@rallly.co";

const ZONED_POLL_ID = "cross-tz-zoned-poll";
const PINNED_POLL_ID = "cross-tz-pinned-poll";
const FLOATING_POLL_ID = "cross-tz-floating-poll";
const DATE_POLL_ID = "cross-tz-date-poll";
const FIXED_EVENT_ID = "cross-tz-fixed-event";
const ALL_DAY_EVENT_ID = "cross-tz-all-day-event";

// Always next year so the fixtures stay in the future. September avoids DST
// transitions in both zones (Kathmandu has none; St. John's is on NDT).
const YEAR = new Date().getFullYear() + 1;

// 16:00Z: 21:45 in Kathmandu, 13:30 in St. John's (same day in both, so only
// the time of day shifts).
const ZONED_POLL_START = new Date(`${YEAR}-09-10T16:00:00.000Z`);
// Stored wall time 00:30. A viewer west of UTC would see the previous day if
// this were wrongly treated as an instant.
const FLOATING_POLL_START = new Date(`${YEAR}-09-10T00:30:00.000Z`);
const DATE_POLL_START = new Date(`${YEAR}-09-10T00:00:00.000Z`);
// 20:00Z: already September 11 in Kathmandu, still September 10 in
// St. John's, so both the date and the time must shift.
const FIXED_EVENT_START = new Date(`${YEAR}-09-10T20:00:00.000Z`);
const FIXED_EVENT_END = new Date(`${YEAR}-09-10T21:00:00.000Z`);
const ALL_DAY_EVENT_START = new Date(`${YEAR}-09-10T00:00:00.000Z`);
const ALL_DAY_EVENT_END = new Date(`${YEAR}-09-11T00:00:00.000Z`);

function watchForHydrationErrors(page: Page) {
  const errors: string[] = [];
  const isHydrationError = (text: string) =>
    /hydrat/i.test(text) || /minified react error #(418|423|425)/i.test(text);

  page.on("console", (message) => {
    if (message.type() === "error" && isHydrationError(message.text())) {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    if (isHydrationError(error.message)) {
      errors.push(error.message);
    }
  });
  return errors;
}

async function readWhenHydrated(page: Page, testIdOrSelector: string) {
  const locator = (
    testIdOrSelector.includes(" ")
      ? page.locator(testIdOrSelector)
      : page.getByTestId(testIdOrSelector)
  ).first();
  // Datetime components render blank until hydration, when the viewer's
  // zone is known.
  await expect(locator).not.toHaveText(/^[\s ]*$/);
  const text = await locator.textContent();
  return text?.trim() ?? "";
}

/** The first option's full date and time, as its radio group is named. */
function readOptionLegend(page: Page) {
  return readWhenHydrated(page, "main fieldset:has(input[type=radio]) legend");
}

/** What the first option shows on screen: its day heading, then its row. */
async function readVisibleOption(page: Page) {
  const heading = await readWhenHydrated(page, "main section:has(fieldset) h3");
  const row = await readWhenHydrated(page, "option-time");
  return `${heading} ${row}`;
}

const SEPTEMBER_10 = /\bSep\w* 10\b/;

/**
 * Formats an instant with the page's own Intl engine (matching the app's
 * "time" preset) in the context's zone, or a fixed zone when given.
 */
function formatTimeInPage(page: Page, iso: string, timeZone?: string) {
  return page.evaluate(
    ([value, zone]) =>
      new Intl.DateTimeFormat("en", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: zone,
      }).format(new Date(value)),
    [iso, timeZone] as const,
  );
}

async function seed() {
  await cleanup();

  const user = await prisma.user.create({
    data: {
      email: HOST_EMAIL,
      name: "Cross TZ Host",
      locale: "en",
      timeZone: "Europe/London",
      timeFormat: "hours24",
      emailVerified: true,
    },
  });

  const space = await prisma.space.create({
    data: {
      name: "Cross TZ Space",
      ownerId: user.id,
      tier: "hobby",
    },
  });

  await prisma.poll.create({
    data: {
      id: ZONED_POLL_ID,
      title: "Cross TZ Zoned Poll",
      kind: "time",
      timeZone: "Europe/London",
      options: {
        create: { startTime: ZONED_POLL_START, duration: 60 },
      },
    },
  });

  await prisma.poll.create({
    data: {
      id: PINNED_POLL_ID,
      title: "Cross TZ Pinned Poll",
      kind: "time",
      timeZone: ZONE_A,
      displayTimeZone: ZONE_A,
      options: {
        create: { startTime: ZONED_POLL_START, duration: 60 },
      },
    },
  });

  await prisma.poll.create({
    data: {
      id: FLOATING_POLL_ID,
      title: "Cross TZ Floating Poll",
      kind: "time",
      timeZone: null,
      floating: true,
      options: {
        create: { startTime: FLOATING_POLL_START, duration: 60 },
      },
    },
  });

  await prisma.poll.create({
    data: {
      id: DATE_POLL_ID,
      title: "Cross TZ Date Poll",
      kind: "date",
      timeZone: null,
      options: {
        create: { startTime: DATE_POLL_START, duration: 0 },
      },
    },
  });

  await prisma.scheduledEvent.create({
    data: {
      id: FIXED_EVENT_ID,
      uid: `${FIXED_EVENT_ID}-uid`,
      userId: user.id,
      spaceId: space.id,
      title: "Cross TZ Fixed Event",
      timeZone: "Europe/London",
      start: FIXED_EVENT_START,
      end: FIXED_EVENT_END,
      allDay: false,
    },
  });

  await prisma.scheduledEvent.create({
    data: {
      id: ALL_DAY_EVENT_ID,
      uid: `${ALL_DAY_EVENT_ID}-uid`,
      userId: user.id,
      spaceId: space.id,
      title: "Cross TZ All Day Event",
      timeZone: null,
      start: ALL_DAY_EVENT_START,
      end: ALL_DAY_EVENT_END,
      allDay: true,
    },
  });
}

async function cleanup() {
  await prisma.poll.deleteMany({
    where: {
      id: {
        in: [ZONED_POLL_ID, PINNED_POLL_ID, FLOATING_POLL_ID, DATE_POLL_ID],
      },
    },
  });
  await prisma.scheduledEvent.deleteMany({
    where: { id: { in: [FIXED_EVENT_ID, ALL_DAY_EVENT_ID] } },
  });
  await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
}

test.describe("cross-timezone rendering", () => {
  let contextA: BrowserContext;
  let contextB: BrowserContext;

  test.beforeAll(async ({ browser }) => {
    await seed();
    contextA = await browser.newContext({
      timezoneId: ZONE_A,
      locale: "en-US",
    });
    contextB = await browser.newContext({
      timezoneId: ZONE_B,
      locale: "en-US",
    });
  });

  test.afterAll(async () => {
    await contextA?.close();
    await contextB?.close();
    await cleanup();
  });

  async function openInBothZones(path: string) {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const errorsA = watchForHydrationErrors(pageA);
    const errorsB = watchForHydrationErrors(pageB);
    await Promise.all([pageA.goto(path), pageB.goto(path)]);
    return {
      pageA,
      pageB,
      expectNoHydrationErrors: () => {
        expect(errorsA).toEqual([]);
        expect(errorsB).toEqual([]);
      },
      close: async () => {
        await pageA.close();
        await pageB.close();
      },
    };
  }

  test("poll with a time zone shifts slot times between viewers", async () => {
    const { pageA, pageB, expectNoHydrationErrors, close } =
      await openInBothZones(`/invite/${ZONED_POLL_ID}`);

    const startIso = ZONED_POLL_START.toISOString();
    const [legendA, legendB] = await Promise.all([
      readOptionLegend(pageA),
      readOptionLegend(pageB),
    ]);
    const timeA = await formatTimeInPage(pageA, startIso); // 9:45 PM
    const timeB = await formatTimeInPage(pageB, startIso); // 1:30 PM

    const [visibleA, visibleB] = await Promise.all([
      readVisibleOption(pageA),
      readVisibleOption(pageB),
    ]);

    expect(timeA).not.toBe(timeB);
    expect(legendA).toContain(timeA);
    expect(legendB).toContain(timeB);
    expect(visibleA).toContain(timeA);
    expect(visibleB).toContain(timeB);

    expectNoHydrationErrors();
    await close();
  });

  test("floating time poll shows identical times to every viewer", async () => {
    const { pageA, pageB, expectNoHydrationErrors, close } =
      await openInBothZones(`/invite/${FLOATING_POLL_ID}`);

    const [legendA, legendB] = await Promise.all([
      readOptionLegend(pageA),
      readOptionLegend(pageB),
    ]);

    // Floating wall times are stored as UTC and must render unshifted.
    const expected = await formatTimeInPage(
      pageA,
      FLOATING_POLL_START.toISOString(),
      "UTC",
    ); // 12:30 AM
    expect(legendA).toContain(expected);
    expect(legendB).toContain(expected);
    // A viewer west of UTC must not see the previous day.
    expect(legendA).toMatch(SEPTEMBER_10);
    expect(legendB).toMatch(SEPTEMBER_10);

    const [visibleA, visibleB] = await Promise.all([
      readVisibleOption(pageA),
      readVisibleOption(pageB),
    ]);
    expect(visibleA).toContain(expected);
    expect(visibleB).toContain(expected);
    expect(visibleA).toMatch(SEPTEMBER_10);
    expect(visibleB).toMatch(SEPTEMBER_10);

    expectNoHydrationErrors();
    await close();
  });

  test("pinned poll shows the pinned zone to a viewer in another zone", async () => {
    const page = await contextB.newPage();
    const errors = watchForHydrationErrors(page);
    await page.goto(`/invite/${PINNED_POLL_ID}`);

    const pinnedTime = await formatTimeInPage(
      page,
      ZONED_POLL_START.toISOString(),
      ZONE_A,
    ); // 9:45 PM
    expect(await readOptionLegend(page)).toContain(pinnedTime);
    expect(await readVisibleOption(page)).toContain(pinnedTime);
    await expect(
      page.getByRole("button", { name: "Kathmandu time. Change time zone" }),
    ).toBeVisible();

    expect(errors).toEqual([]);
    await page.close();
  });

  test("pinned poll ignores a zone override set elsewhere", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      timezoneId: ZONE_B,
      locale: "en-US",
    });
    await context.addCookies([
      {
        name: "rallly_time_zone_override",
        value: ZONE_B,
        url: baseURL ?? "http://localhost:3002",
      },
    ]);
    const page = await context.newPage();
    await page.goto(`/invite/${PINNED_POLL_ID}`);

    const pinnedTime = await formatTimeInPage(
      page,
      ZONED_POLL_START.toISOString(),
      ZONE_A,
    ); // 9:45 PM
    expect(await readOptionLegend(page)).toContain(pinnedTime);

    await context.close();
  });

  test("picking a zone on a pinned poll doesn't change other polls", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      timezoneId: ZONE_A,
      locale: "en-US",
    });
    const page = await context.newPage();
    await page.goto(`/invite/${PINNED_POLL_ID}`);
    await readOptionLegend(page);

    await page.getByRole("button", { name: /Change time zone$/ }).click();
    const picker = page.getByRole("dialog", { name: "Time zone" });
    await picker.getByPlaceholder("Search time zone…").fill("St Johns");
    await picker.getByRole("option", { name: /^St Johns/ }).click();
    await expect(picker).toBeHidden();

    const startIso = ZONED_POLL_START.toISOString();
    const timeB = await formatTimeInPage(page, startIso, ZONE_B); // 1:30 PM
    await expect(
      page.locator("main fieldset:has(input[type=radio]) legend").first(),
    ).toContainText(timeB);

    await page.goto(`/invite/${ZONED_POLL_ID}`);
    const timeA = await formatTimeInPage(page, startIso, ZONE_A); // 9:45 PM
    expect(await readOptionLegend(page)).toContain(timeA);

    await context.close();
  });

  test("floating poll shows the not-converted label and no picker", async () => {
    const page = await contextB.newPage();
    await page.goto(`/invite/${FLOATING_POLL_ID}`);
    await readOptionLegend(page);

    await expect(
      page.getByText("Times aren't converted to your time zone"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Change time zone$/ }),
    ).toHaveCount(0);

    await page.close();
  });

  test("all-day date poll shows the same date to every viewer", async () => {
    const { pageA, pageB, expectNoHydrationErrors, close } =
      await openInBothZones(`/invite/${DATE_POLL_ID}`);

    const [legendA, legendB] = await Promise.all([
      readOptionLegend(pageA),
      readOptionLegend(pageB),
    ]);

    expect(legendA).toMatch(SEPTEMBER_10);
    expect(legendB).toMatch(SEPTEMBER_10);

    // On screen the heading carries the month and the row the day.
    const [visibleA, visibleB] = await Promise.all([
      readVisibleOption(pageA),
      readVisibleOption(pageB),
    ]);
    for (const visible of [visibleA, visibleB]) {
      expect(visible).toMatch(/\bSep/);
      // The row's day and weekday sit side by side ("10Fri").
      expect(visible).toMatch(/\s10(?!\d)/);
    }

    expectNoHydrationErrors();
    await close();
  });

  test("event with a time zone shifts date and time between viewers", async () => {
    const { pageA, pageB, expectNoHydrationErrors, close } =
      await openInBothZones(`/e/${FIXED_EVENT_ID}`);

    const startIso = FIXED_EVENT_START.toISOString();
    const [dateA, dateB, rangeA, rangeB] = await Promise.all([
      readWhenHydrated(pageA, "event-start-date"),
      readWhenHydrated(pageB, "event-start-date"),
      readWhenHydrated(pageA, "event-time-range"),
      readWhenHydrated(pageB, "event-time-range"),
    ]);

    // 20:00 UTC is already the 11th in Kathmandu and still the 10th in
    // St. John's.
    expect(dateA).toContain("September 11");
    expect(dateB).toContain("September 10");

    const expectedStartA = await formatTimeInPage(pageA, startIso); // 1:45 AM
    const expectedStartB = await formatTimeInPage(pageB, startIso); // 5:30 PM
    expect(rangeA).toContain(expectedStartA.split(/\s/)[0]);
    expect(rangeB).toContain(expectedStartB.split(/\s/)[0]);
    expect(rangeA).not.toBe(rangeB);

    expectNoHydrationErrors();
    await close();
  });

  test("all-day event shows the same date to every viewer", async () => {
    const { pageA, pageB, expectNoHydrationErrors, close } =
      await openInBothZones(`/e/${ALL_DAY_EVENT_ID}`);

    const [dateA, dateB, rangeA, rangeB] = await Promise.all([
      readWhenHydrated(pageA, "event-start-date"),
      readWhenHydrated(pageB, "event-start-date"),
      readWhenHydrated(pageA, "event-time-range"),
      readWhenHydrated(pageB, "event-time-range"),
    ]);

    expect(dateA).toContain("September 10");
    expect(dateB).toBe(dateA);
    expect(rangeA).toBe("All day");
    expect(rangeB).toBe("All day");

    expectNoHydrationErrors();
    await close();
  });
});

const ADMIN_HOST_EMAIL = "cross-tz-admin-host@rallly.co";
const ADMIN_PINNED_POLL_ID = "cross-tz-admin-pinned-poll";
const ADMIN_FLOATING_POLL_ID = "cross-tz-admin-floating-poll";
// 17:00 in London (the host's zone), 21:45 in Kathmandu, 16:00 in UTC.
const ACTIVITY_AT = new Date(`${YEAR}-09-10T16:00:00.000Z`);

async function cleanupAdmin() {
  await prisma.poll.deleteMany({
    where: { id: { in: [ADMIN_PINNED_POLL_ID, ADMIN_FLOATING_POLL_ID] } },
  });
  await prisma.user.deleteMany({ where: { email: ADMIN_HOST_EMAIL } });
}

async function seedAdminPoll({
  id,
  userId,
  spaceId,
  zone,
}: {
  id: string;
  userId: string;
  spaceId: string;
  zone: { displayTimeZone: string } | { floating: true };
}) {
  const poll = await prisma.poll.create({
    data: {
      id,
      title: `Cross TZ Admin ${id}`,
      kind: "time",
      userId,
      spaceId,
      timeZone: "floating" in zone ? null : zone.displayTimeZone,
      ...zone,
      options: {
        create: {
          startTime:
            "floating" in zone ? FLOATING_POLL_START : ZONED_POLL_START,
          duration: 60,
        },
      },
      activities: {
        create: {
          type: "poll_created",
          userId,
          payload: { title: `Cross TZ Admin ${id}` },
          createdAt: ACTIVITY_AT,
        },
      },
    },
    include: { options: true },
  });
  // A response, so the overview lists its top dates.
  await prisma.participant.create({
    data: {
      name: "Alice",
      locale: "en",
      token: `${id}-token-${Date.now()}`,
      pollId: poll.id,
      votes: {
        create: { optionId: poll.options[0].id, pollId: poll.id, type: "yes" },
      },
    },
  });
}

test.describe("cross-timezone poll admin pages", () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    await cleanupAdmin();
    const user = await createUserInDb({
      email: ADMIN_HOST_EMAIL,
      name: "Cross TZ Admin Host",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await seedAdminPoll({
      id: ADMIN_PINNED_POLL_ID,
      userId: user.id,
      spaceId: space.id,
      zone: { displayTimeZone: ZONE_A },
    });
    await seedAdminPoll({
      id: ADMIN_FLOATING_POLL_ID,
      userId: user.id,
      spaceId: space.id,
      zone: { floating: true },
    });
    // The host's account zone is London; the browser is somewhere else.
    context = await browser.newContext({ timezoneId: ZONE_B, locale: "en-US" });
    page = await context.newPage();
    await loginWithEmail(page, { email: ADMIN_HOST_EMAIL });
  });

  test.afterAll(async () => {
    await context?.close();
    await cleanupAdmin();
  });

  test("pinned poll overview shows its top date in the pinned zone", async () => {
    await page.goto(`/polls/${ADMIN_PINNED_POLL_ID}`);
    const pinnedTime = await formatTimeInPage(
      page,
      ZONED_POLL_START.toISOString(),
      ZONE_A,
    ); // 9:45 PM
    await expect(page.locator("#poll-top-dates")).toContainText(pinnedTime);
  });

  test("poll admin pages have no time zone picker", async () => {
    for (const id of [ADMIN_PINNED_POLL_ID, ADMIN_FLOATING_POLL_ID]) {
      for (const path of ["", "/results"]) {
        await page.goto(`/polls/${id}${path}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(
          page.getByRole("button", { name: /Change time zone$/ }),
        ).toHaveCount(0);
      }
    }
  });

  test("activity timestamps stay in the viewer's zone on pinned and floating polls", async () => {
    for (const id of [ADMIN_PINNED_POLL_ID, ADMIN_FLOATING_POLL_ID]) {
      await page.goto(`/polls/${id}/activity`);
      const created = page
        .locator("li", { hasText: "Poll created" })
        .locator("time")
        .first();
      // The host's own zone, not the poll's (21:45) or UTC (16:00).
      await expect(created).toContainText("17:00");
    }
  });
});
