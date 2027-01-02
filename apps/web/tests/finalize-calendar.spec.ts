import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { nanoid } from "@rallly/utils/nanoid";
import superjson from "superjson";
import {
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
} from "@/features/calendars/constants";
import type { BusyTimesProblem } from "@/features/calendars/types";
import {
  createUserInDb,
  fromNow,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

/**
 * The calendar and guest list choices of the finalize dialog. The host's
 * credential can't be read, so no request reaches Google and every create
 * fails; what is sent to Google is covered by the calendar entries spec.
 */

const HOST_EMAIL = "finalize-calendar-host@rallly.co";
const MEMBER_EMAIL = "finalize-calendar-member@example.com";
const GUEST_LIST = "Show participant list";

async function cleanup() {
  const users = await prisma.user.findMany({
    where: { email: { in: [HOST_EMAIL, MEMBER_EMAIL] } },
    select: { id: true },
  });
  const userId = { in: users.map((user) => user.id) };
  await prisma.queuedEmail.deleteMany({ where: { userId } });
  await prisma.poll.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
}

async function createHost() {
  const user = await createUserInDb({ email: HOST_EMAIL, name: "Host" });
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  return { userId: user.id, spaceId: space.id };
}

/** Connects an account with a default calendar, a second one and a shared one. */
async function connectCalendars(userId: string) {
  const account = { userId, provider: "google", providerAccountId: nanoid() };
  const credential = await prisma.credential.create({
    data: {
      ...account,
      type: "OAUTH",
      secret: "unreadable",
      scopes: [...GOOGLE_CALENDAR_SCOPES, GOOGLE_CALENDAR_EVENTS_SCOPE],
    },
  });
  const connection = await prisma.calendarConnection.create({
    data: {
      ...account,
      integrationId: "google-calendar",
      email: HOST_EMAIL,
      credentialId: credential.id,
    },
  });
  const createCalendar = (name: string, accessRole: "owner" | "reader") =>
    prisma.providerCalendar.create({
      data: {
        calendarConnectionId: connection.id,
        providerCalendarId: name.toLowerCase(),
        name,
        isWritable: accessRole === "owner",
        providerData: { accessRole },
      },
    });
  const personal = await createCalendar("Personal", "owner");
  await createCalendar("Work", "owner");
  await createCalendar("Shared", "reader");
  await prisma.user.update({
    where: { id: userId },
    data: { defaultDestinationCalendarId: personal.id },
  });
  return { connectionId: connection.id };
}

async function openDialog({
  page,
  userId,
  spaceId,
  hideParticipants = false,
  floating = false,
  email = HOST_EMAIL,
}: {
  page: Page;
  userId: string;
  spaceId: string;
  hideParticipants?: boolean;
  /** Stores the time as a wall time without a zone. */
  floating?: boolean;
  /** Who finalizes. */
  email?: string;
}) {
  const pollId = nanoid();
  await prisma.poll.create({
    data: {
      id: pollId,
      title: "Team offsite",
      kind: "time",
      userId,
      spaceId,
      timeZone: floating ? null : "Europe/London",
      floating,
      hideParticipants,
      options: {
        create: {
          startTime: fromNow({ days: 10, startOfHour: true }),
          duration: 60,
        },
      },
      participants: {
        create: ["Ada", "Grace"].map((name) => ({
          name,
          email: `${name.toLowerCase()}@example.com`,
          token: nanoid(32),
        })),
      },
    },
  });
  await loginWithEmail(page, { email });
  await page.goto(`/polls/${pollId}/results`);
  await page.getByRole("button", { name: /^Pick / }).click();
  return { pollId, dialog: page.getByRole("dialog") };
}

const getEvent = (pollId: string) =>
  prisma.scheduledEvent.findFirst({
    where: { pollId },
    select: {
      hideAttendees: true,
      calendarEntry: {
        select: { providerCalendarId: true, showGuestList: true },
      },
    },
  });

test.beforeEach(cleanup);
test.afterAll(cleanup);

test("the event goes to the chosen calendar with the guest list shown", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  const { pollId, dialog } = await openDialog({ page, ...host });

  const calendar = dialog.getByRole("combobox", { name: "Add to calendar" });
  await expect(calendar).toContainText("Personal");
  const guestList = dialog.getByRole("checkbox", { name: GUEST_LIST });
  await expect(guestList).not.toBeChecked();
  await guestList.click();
  await calendar.click();
  await expect(page.getByRole("option", { name: "Shared" })).toHaveCount(0);
  await page.getByRole("option", { name: "Work" }).click();
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  await expect(
    dialog.getByText("We couldn't add this event to your calendar."),
  ).toBeVisible();
  expect(await getEvent(pollId)).toEqual({
    hideAttendees: false,
    calendarEntry: { providerCalendarId: "work", showGuestList: true },
  });
});

test("without a calendar there is no guest list to show and no entry", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  const { pollId, dialog } = await openDialog({ page, ...host });

  await dialog.getByRole("checkbox", { name: GUEST_LIST }).click();
  await dialog.getByRole("combobox", { name: "Add to calendar" }).click();
  await page.getByRole("option", { name: "Don't add to a calendar" }).click();
  await expect(dialog.getByRole("checkbox", { name: GUEST_LIST })).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  expect(await getEvent(pollId)).toEqual({
    hideAttendees: true,
    calendarEntry: null,
  });
});

test("a poll that hides its participants never shows the guest list", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  const { pollId, dialog } = await openDialog({ page, ...host });
  await dialog.getByRole("checkbox", { name: GUEST_LIST }).click();
  // Turned on elsewhere while the dialog is open.
  await prisma.poll.update({
    where: { id: pollId },
    data: { hideParticipants: true },
  });
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  expect(await getEvent(pollId)).toEqual({
    hideAttendees: true,
    calendarEntry: { providerCalendarId: "personal", showGuestList: false },
  });
});

test("the guest list choice is not offered when participants are hidden", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  const { dialog } = await openDialog({
    page,
    ...host,
    hideParticipants: true,
  });
  await expect(
    dialog.getByRole("combobox", { name: "Add to calendar" }),
  ).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: GUEST_LIST })).toHaveCount(
    0,
  );
});

test("a calendar disconnected since the page loaded does not stop the booking", async ({
  page,
}) => {
  const host = await createHost();
  const { connectionId } = await connectCalendars(host.userId);
  const { pollId, dialog } = await openDialog({ page, ...host });
  await prisma.calendarConnection.delete({ where: { id: connectionId } });
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(
    dialog.getByText("We couldn't add this event to your calendar."),
  ).toBeVisible();
  expect((await getEvent(pollId))?.calendarEntry).toBeNull();
});

test("a host without a connected calendar is offered to connect one", async ({
  page,
}) => {
  const host = await createHost();
  const { dialog } = await openDialog({ page, ...host });
  await expect(
    dialog.getByRole("combobox", { name: "Add to calendar" }),
  ).toContainText("Don't add to a calendar");
  await expect(dialog.getByRole("checkbox", { name: GUEST_LIST })).toHaveCount(
    0,
  );

  await dialog.getByRole("link", { name: "Connect a calendar" }).click();
  await page.waitForURL("**/settings/calendars");
  await expect(
    page.getByRole("heading", { name: "Calendars", exact: true }),
  ).toBeVisible();
});

test("an account that can't create events isn't offered as the default", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  await prisma.credential.updateMany({
    where: { userId: host.userId },
    data: { scopes: GOOGLE_CALENDAR_SCOPES },
  });
  await loginWithEmail(page, { email: HOST_EMAIL });
  await page.goto("/settings/calendars");

  const select = page.getByRole("combobox", { name: "Default calendar" });
  await expect(select).toContainText("No calendar selected");
  await select.click();
  await expect(page.getByRole("option")).toHaveText(["No calendar selected"]);
});

test("the calendar shown as none stays none when one is connected meanwhile", async ({
  page,
}) => {
  const host = await createHost();
  const { pollId, dialog } = await openDialog({ page, ...host });
  await expect(
    dialog.getByRole("combobox", { name: "Add to calendar" }),
  ).toContainText("Don't add to a calendar");
  // Connected in another tab.
  await connectCalendars(host.userId);

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/polls/${pollId}/**`, async (route) => {
    if (route.request().method() === "POST") {
      await held;
    }
    await route.continue();
  });
  await dialog.getByRole("button", { name: /^Finalize/ }).click();
  // Leaving now would hide the result. Forced, as Playwright waits for a
  // disabled link to become enabled.
  const connect = dialog.getByRole("link", { name: "Connect a calendar" });
  await expect(connect).toBeDisabled();
  await connect.click({ force: true });
  release();

  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  expect((await getEvent(pollId))?.calendarEntry).toBeNull();
});

test("another member cannot keep the event out of the owner's default calendar", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  await upgradeSpaceToPro({ ...host, seats: 2 });
  await prisma.space.update({
    where: { id: host.spaceId },
    data: { shared: true },
  });
  const member = await createUserInDb({ email: MEMBER_EMAIL, name: "Member" });
  await prisma.spaceMember.create({
    data: {
      spaceId: host.spaceId,
      userId: member.id,
      role: "MEMBER",
      // The active space is the latest selected; the default can tie with the
      // member's own space.
      lastSelectedAt: fromNow({ days: 1 }),
    },
  });
  const { pollId, dialog } = await openDialog({
    page,
    ...host,
    email: MEMBER_EMAIL,
  });
  await expect(
    dialog.getByRole("combobox", { name: "Add to calendar" }),
  ).toHaveCount(0);

  // The dialog names no calendar for a member, so the request is changed to.
  let changed = false;
  await page.route(`**/polls/${pollId}/**`, async (route) => {
    const body = route.request().postData();
    if (!body?.includes('"calendarId":"$undefined"')) {
      return route.continue();
    }
    changed = true;
    await route.continue({
      postData: body.replace('"calendarId":"$undefined"', '"calendarId":null'),
    });
  });
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  expect(changed).toBe(true);
  expect((await getEvent(pollId))?.calendarEntry).toMatchObject({
    providerCalendarId: "personal",
  });
});

test("the host is told when the calendar event is not confirmed", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  const { pollId, dialog } = await openDialog({ page, ...host });
  // Only a server that loses its database mid-booking answers this way.
  await page.route(`**/polls/${pollId}/**`, async (route) => {
    if (route.request().method() !== "POST") {
      return route.continue();
    }
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        '"calendarEvent":"failed"',
        '"calendarEvent":"pending"',
      ),
    });
  });
  await dialog.getByRole("button", { name: /^Finalize/ }).click();

  await expect(
    dialog.getByText(
      "We couldn't confirm that this event is in your calendar.",
    ),
  ).toBeVisible();
});

/** Answers the dialog's request for busy times in place of Google. */
async function stubBusyTimes(
  page: Page,
  getBusyTimes: (period: { start: Date; end: Date; timeZone: string }) => {
    start: Date;
    end: Date;
  }[],
  problem: BusyTimesProblem | null = null,
) {
  await page.route("**/api/trpc/calendars.busyTimes**", async (route) => {
    const input = JSON.parse(
      new URL(route.request().url()).searchParams.get("input") ?? "",
    );
    const period = superjson.deserialize<{
      start: Date;
      end: Date;
      timeZone: string;
    }>(input[0]);
    await route.fulfill({
      json: [
        {
          result: {
            data: superjson.serialize({
              busyTimes: getBusyTimes(period),
              problem,
            }),
          },
        },
      ],
    });
  });
}

const CONFLICT = "Your calendar shows that you're busy at this time";
const CHECKING = "Checking your calendar";
const UNAVAILABLE = "We couldn't check all of your calendars";

test("the host is warned of a conflict and can still finalize", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  await stubBusyTimes(page, (period) => [period]);
  const { dialog } = await openDialog({ page, ...host });

  await expect(dialog.getByText(CONFLICT)).toBeVisible();
  await dialog.getByRole("button", { name: /^Finalize/ }).click();
  await expect(dialog.getByText("Date scheduled")).toBeVisible();
});

test("the host is told while their calendars are being checked", async ({
  page,
}) => {
  const host = await createHost();
  const { connectionId } = await connectCalendars(host.userId);
  await prisma.providerCalendar.updateMany({
    where: { calendarConnectionId: connectionId },
    data: { isSelected: true },
  });
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await stubBusyTimes(page, (period) => [period]);
  // Runs before the stub, which answers once this lets the request through.
  await page.route("**/api/trpc/calendars.busyTimes**", async (route) => {
    await answered;
    await route.fallback();
  });
  const { dialog } = await openDialog({ page, ...host });

  await expect(dialog.getByText(CHECKING)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Finalize/ })).toBeEnabled();
  answer();
  await expect(dialog.getByText(CONFLICT)).toBeVisible();
  await expect(dialog.getByText(CHECKING)).toHaveCount(0);
});

test("a host with no calendars to check is not told of a check", async ({
  page,
}) => {
  const host = await createHost();
  const requested = page.waitForRequest("**/api/trpc/calendars.busyTimes**");
  // Never answered, so the check stays under way.
  await page.route("**/api/trpc/calendars.busyTimes**", () => {});
  const { dialog } = await openDialog({ page, ...host });

  await requested;
  await expect(dialog.getByRole("button", { name: /^Finalize/ })).toBeVisible();
  await expect(dialog.getByText(CHECKING)).toHaveCount(0);
});

test("a floating time is checked on the owner's clock", async ({ page }) => {
  const host = await createHost();
  await prisma.user.update({
    where: { id: host.userId },
    data: { timeZone: "Asia/Tokyo" },
  });
  await connectCalendars(host.userId);
  // The poll's hour as clocks in Tokyo, 9 hours ahead of UTC, read it.
  const start = fromNow({ days: 10, hours: -9, startOfHour: true });
  // All-day events are placed on that clock too, not on the device's.
  await stubBusyTimes(page, ({ timeZone }) =>
    timeZone === "Asia/Tokyo"
      ? [{ start, end: new Date(start.getTime() + 60 * 60 * 1000) }]
      : [],
  );
  const { dialog } = await openDialog({ page, ...host, floating: true });

  await expect(dialog.getByText(CONFLICT)).toBeVisible();
});

test("a busy time that ends when the event starts is no conflict", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  // The problem shows once the answer has rendered.
  await stubBusyTimes(
    page,
    ({ start }) => [
      { start: new Date(start.getTime() - 60 * 60 * 1000), end: start },
    ],
    "unavailable",
  );
  const { dialog } = await openDialog({ page, ...host });

  await expect(dialog.getByText(UNAVAILABLE)).toBeVisible();
  await expect(dialog.getByText(CONFLICT)).toHaveCount(0);
});

test("a conflict does not hide that another calendar can't be checked", async ({
  page,
}) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  await stubBusyTimes(page, (period) => [period], "unavailable");
  const { dialog } = await openDialog({ page, ...host });

  await expect(dialog.getByText(CONFLICT)).toBeVisible();
  await expect(dialog.getByText(UNAVAILABLE)).toBeVisible();
});

test("the host is told when a calendar can't be checked", async ({ page }) => {
  const host = await createHost();
  const { connectionId } = await connectCalendars(host.userId);
  await prisma.providerCalendar.updateMany({
    where: { calendarConnectionId: connectionId },
    data: { isSelected: true },
  });
  const { dialog } = await openDialog({ page, ...host });
  await expect(dialog.getByText(UNAVAILABLE)).toBeVisible();

  // Google Meet can replace the shared credential with one that has no
  // calendar permissions.
  await prisma.credential.updateMany({
    where: { userId: host.userId },
    data: { scopes: [] },
  });
  await page.goto("/new");
  await page.getByRole("tab", { name: "Week view" }).click();
  await expect(
    page.getByText("We can't access one of your calendar accounts"),
  ).toBeVisible();
});

test("another member never sees the owner's conflicts", async ({ page }) => {
  const host = await createHost();
  await connectCalendars(host.userId);
  await upgradeSpaceToPro({ ...host, seats: 2 });
  await prisma.space.update({
    where: { id: host.spaceId },
    data: { shared: true },
  });
  const member = await createUserInDb({ email: MEMBER_EMAIL, name: "Member" });
  await prisma.spaceMember.create({
    data: {
      spaceId: host.spaceId,
      userId: member.id,
      role: "MEMBER",
      // The active space is the latest selected; the default can tie with the
      // member's own space.
      lastSelectedAt: fromNow({ days: 1 }),
    },
  });
  let requests = 0;
  await stubBusyTimes(page, (period) => {
    requests++;
    return [period];
  });
  const { dialog } = await openDialog({ page, ...host, email: MEMBER_EMAIL });

  // Finalizing gives a request the dialog should not make time to arrive.
  await dialog.getByRole("button", { name: /^Finalize/ }).click();
  await expect(dialog.getByText("Date scheduled")).toBeVisible();
  expect(requests).toBe(0);
});
