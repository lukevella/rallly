import { randomUUID } from "node:crypto";
import type { Browser } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  createUserInDb,
  fromNow,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

// An event without a host still belongs to its space. Admins can find,
// assign and cancel it, also while members only see their own events.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];
const createdSpaceIds: string[] = [];

async function createEvent({
  title,
  spaceId,
  userId,
}: {
  title: string;
  spaceId: string;
  userId: string | null;
}) {
  return prisma.scheduledEvent.create({
    data: {
      uid: `${randomUUID()}@rallly.co`,
      title,
      userId,
      spaceId,
      start: fromNow({ days: 1, startOfHour: true }),
      end: fromNow({ days: 1, hours: 1, startOfHour: true }),
    },
  });
}

async function createSpace({
  name,
  shared,
}: {
  name: string;
  shared: boolean;
}) {
  const ownerEmail = `events-${name}-owner-${runId}@example.com`;
  const memberEmail = `events-${name}-member-${runId}@example.com`;
  const owner = await createUserInDb({
    email: ownerEmail,
    name: "Olive Owner",
  });
  const member = await createUserInDb({
    email: memberEmail,
    name: "Max Member",
  });
  createdUserIds.push(owner.id, member.id);

  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: owner.id },
  });
  createdSpaceIds.push(space.id);
  await upgradeSpaceToPro({ spaceId: space.id, userId: owner.id, seats: 3 });
  await prisma.space.update({ where: { id: space.id }, data: { shared } });
  await prisma.spaceMember.create({
    data: {
      spaceId: space.id,
      userId: member.id,
      role: "MEMBER",
      // Makes this the member's active space
      lastSelectedAt: fromNow({ days: 1 }),
    },
  });

  await createEvent({
    title: "Owner event",
    spaceId: space.id,
    userId: owner.id,
  });
  await createEvent({
    title: "Member event",
    spaceId: space.id,
    userId: member.id,
  });
  const unassigned = await createEvent({
    title: "Orphan event",
    spaceId: space.id,
    userId: null,
  });

  return { space, owner, member, ownerEmail, memberEmail, unassigned };
}

async function openEvents(browser: Browser, email: string, path = "/") {
  const page = await (await browser.newContext()).newPage();
  await loginWithEmail(page, { email });
  await page.goto(path);
  return { page, main: page.getByRole("main") };
}

test.afterAll(async () => {
  await prisma.poll.deleteMany({ where: { spaceId: { in: createdSpaceIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test.describe("Unassigned events", () => {
  test("the owner finds one and assigns it along with its poll", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { space, owner, member, ownerEmail, unassigned } = await createSpace({
      name: "private",
      shared: false,
    });
    const poll = await prisma.poll.create({
      data: {
        id: `orphan-event-poll-${runId}`,
        title: "Orphan event",
        spaceId: space.id,
        userId: null,
        kind: "time",
        status: "scheduled",
        events: { connect: { id: unassigned.id } },
      },
    });

    const { page, main } = await openEvents(browser, ownerEmail);
    await expect(main.getByText("Owner event").last()).toBeVisible();
    await expect(main.getByText("Orphan event")).toHaveCount(0);

    await main.getByRole("combobox").click();
    await page.getByRole("option", { name: "Unassigned" }).click();
    await expect(main.getByText("Orphan event")).toBeVisible();
    await expect(main.getByText("Member event")).toHaveCount(0);

    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Assign" }).click();
    const dialog = page.getByRole("dialog", { name: "Assign event" });
    await dialog.getByRole("combobox", { name: "Assign to" }).click();
    await page.getByRole("option", { name: "Max Member" }).click();
    await dialog.getByRole("button", { name: "Assign" }).click();
    await expect(page.getByText("Event assigned")).toBeVisible();
    await expect(main.getByText("Orphan event")).toHaveCount(0);

    const event = await prisma.scheduledEvent.findUniqueOrThrow({
      where: { id: unassigned.id },
      select: { userId: true, poll: { select: { userId: true } } },
    });
    expect(event).toEqual({
      userId: member.id,
      poll: { userId: member.id },
    });
    const activity = await prisma.pollActivity.findFirstOrThrow({
      where: { pollId: poll.id, type: "poll_organizer_changed" },
    });
    expect(activity.userId).toBe(owner.id);
    expect(activity.payload).toEqual({
      to: { id: member.id, name: "Max Member" },
      reason: "assigned",
    });
  });

  test("a member of a space without collaboration cannot see them", async ({
    browser,
  }) => {
    const { memberEmail } = await createSpace({
      name: "restricted",
      shared: false,
    });
    const { main } = await openEvents(
      browser,
      memberEmail,
      "/?member=unassigned",
    );
    // The filter is ignored, so the list stays the member's own
    await expect(main.getByText("Member event").last()).toBeVisible();
    await expect(main.getByText("Orphan event")).toHaveCount(0);
    await expect(main.getByRole("combobox")).toHaveCount(0);
  });

  test("only an admin of a shared space can assign or cancel one", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { ownerEmail, memberEmail, unassigned } = await createSpace({
      name: "shared",
      shared: true,
    });
    // Leaves the unassigned event as the only row
    await prisma.scheduledEvent.deleteMany({
      where: { spaceId: unassigned.spaceId, id: { not: unassigned.id } },
    });

    const asMember = await openEvents(browser, memberEmail);
    await expect(asMember.main.getByText("Orphan event").last()).toBeVisible();
    await asMember.page.getByRole("button", { name: "More options" }).click();
    await expect(
      asMember.page.getByRole("menuitem", { name: "Add to calendar" }),
    ).toBeVisible();
    await expect(
      asMember.page.getByRole("menuitem", { name: /Assign|Cancel event/ }),
    ).toHaveCount(0);

    const { page, main } = await openEvents(
      browser,
      ownerEmail,
      "/?member=unassigned",
    );
    await expect(main.getByText("Orphan event").last()).toBeVisible();
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Cancel event" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Cancel event" })
      .click();
    await expect(
      page.getByText("Event canceled", { exact: true }),
    ).toBeVisible();
    const event = await prisma.scheduledEvent.findUniqueOrThrow({
      where: { id: unassigned.id },
    });
    expect(event.status).toBe("canceled");
    expect(event.userId).toBeNull();
  });
});
