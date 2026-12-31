import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  createUserInDb,
  fromNow,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

// A poll without a creator still belongs to its space. Admins can find,
// open, assign and delete it, also while members only see their own polls.
// No date can be picked until it is assigned.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];
const createdSpaceIds: string[] = [];

async function createPoll({
  title,
  spaceId,
  userId,
}: {
  title: string;
  spaceId: string;
  userId: string | null;
}) {
  return prisma.poll.create({
    data: {
      id: `${title.toLowerCase().replace(/\s/g, "-")}-${spaceId}`,
      title,
      userId,
      spaceId,
      kind: "time",
      options: {
        create: { startTime: fromNow({ days: 1, startOfHour: true }) },
      },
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
  const ownerEmail = `${name}-owner-${runId}@example.com`;
  const memberEmail = `${name}-member-${runId}@example.com`;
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

  await createPoll({
    title: "Owner poll",
    spaceId: space.id,
    userId: owner.id,
  });
  await createPoll({
    title: "Member poll",
    spaceId: space.id,
    userId: member.id,
  });
  const unassigned = await createPoll({
    title: "Orphan poll",
    spaceId: space.id,
    userId: null,
  });

  return { space, owner, member, ownerEmail, memberEmail, unassigned };
}

async function openPolls(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await loginWithEmail(page, { email });
  await page.goto("/polls");
  return page;
}

function pollLink(page: Page, title: string) {
  return page.getByRole("link", { name: title });
}

async function openCreatorFilter(page: Page) {
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitem", { name: "Created by" }).click();
}

test.afterAll(async () => {
  await prisma.poll.deleteMany({ where: { spaceId: { in: createdSpaceIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test.describe("Unassigned polls", () => {
  test("the owner finds, opens and deletes them while members only see their own polls", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { ownerEmail, unassigned } = await createSpace({
      name: "private",
      shared: false,
    });

    const page = await openPolls(browser, ownerEmail);
    await expect(pollLink(page, "Owner poll")).toBeVisible();
    await expect(pollLink(page, "Orphan poll")).toHaveCount(0);

    await openCreatorFilter(page);
    await page.getByRole("menuitemradio", { name: "Unassigned" }).click();
    await expect(pollLink(page, "Orphan poll")).toBeVisible();
    await expect(pollLink(page, "Owner poll")).toHaveCount(0);
    await expect(pollLink(page, "Member poll")).toHaveCount(0);

    await page.goto(`/poll/${unassigned.id}`);
    await expect(page).toHaveURL(new RegExp(`/polls/${unassigned.id}$`));
    await page.getByRole("button", { name: "Poll options" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect
      .poll(async () => {
        const poll = await prisma.poll.findUnique({
          where: { id: unassigned.id },
          select: { deletedAt: true },
        });
        return poll === null || poll.deletedAt !== null;
      })
      .toBe(true);
  });

  test("a member of a space without collaboration cannot reach them", async ({
    browser,
  }) => {
    const { memberEmail, unassigned } = await createSpace({
      name: "restricted",
      shared: false,
    });

    const page = await openPolls(browser, memberEmail);
    await expect(pollLink(page, "Member poll")).toBeVisible();

    // The filter is ignored, so the list stays the member's own
    await page.goto("/polls?member=unassigned");
    await expect(pollLink(page, "Member poll")).toBeVisible();
    await expect(pollLink(page, "Orphan poll")).toHaveCount(0);

    await page.goto(`/poll/${unassigned.id}`);
    await expect(page).toHaveURL(new RegExp(`/invite/${unassigned.id}$`));
  });

  test("a shared space lists them with everyone else's and filters on them", async ({
    browser,
  }) => {
    const { ownerEmail } = await createSpace({ name: "shared", shared: true });

    const page = await openPolls(browser, ownerEmail);
    await expect(pollLink(page, "Member poll")).toBeVisible();
    await expect(pollLink(page, "Orphan poll")).toBeVisible();

    await openCreatorFilter(page);
    await page.getByRole("menuitemradio", { name: "Unassigned" }).click();
    await expect(pollLink(page, "Member poll")).toHaveCount(0);
    await expect(pollLink(page, "Orphan poll")).toBeVisible();
  });

  test("assigning one from its page hands over the poll and its event", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { space, owner, member, ownerEmail, unassigned } = await createSpace({
      name: "assign",
      shared: false,
    });
    const event = await prisma.scheduledEvent.create({
      data: {
        id: `assign-event-${runId}`,
        uid: `assign-event-${runId}@rallly.co`,
        title: "Orphan poll",
        spaceId: space.id,
        userId: null,
        start: fromNow({ days: 1, startOfHour: true }),
        end: fromNow({ days: 1, hours: 1, startOfHour: true }),
        status: "confirmed",
      },
    });
    await prisma.poll.update({
      where: { id: unassigned.id },
      data: { status: "scheduled", events: { connect: { id: event.id } } },
    });

    const page = await openPolls(browser, ownerEmail);
    await page.goto(`/polls/${unassigned.id}`);
    await expect(page.getByText("This poll is unassigned")).toBeVisible();
    await page.getByRole("button", { name: "Assign" }).click();
    const dialog = page.getByRole("dialog", { name: "Assign poll" });
    await dialog.getByRole("combobox", { name: "Assign to" }).click();
    await page.getByRole("option", { name: "Max Member" }).click();
    await dialog.getByRole("button", { name: "Assign" }).click();

    // The poll is private to its new organizer, so the owner leaves its page
    await expect(page.getByText("Poll assigned")).toBeVisible();
    await expect(page).toHaveURL(/\/polls$/);

    const poll = await prisma.poll.findUniqueOrThrow({
      where: { id: unassigned.id },
      select: { userId: true, events: { select: { userId: true } } },
    });
    expect(poll.userId).toBe(member.id);
    expect(poll.events).toEqual([{ userId: member.id }]);
    const activity = await prisma.pollActivity.findFirstOrThrow({
      where: { pollId: unassigned.id, type: "poll_organizer_changed" },
    });
    expect(activity.userId).toBe(owner.id);
    expect(activity.payload).toEqual({
      to: { id: member.id, name: "Max Member" },
      reason: "assigned",
    });
  });

  test("a member who left meanwhile cannot be assigned", async ({
    browser,
  }) => {
    const { space, member, ownerEmail, unassigned } = await createSpace({
      name: "stale",
      shared: false,
    });
    const page = await openPolls(browser, ownerEmail);
    await page.goto(`/polls/${unassigned.id}`);
    await page.getByRole("button", { name: "Assign" }).click();
    const dialog = page.getByRole("dialog", { name: "Assign poll" });
    await dialog.getByRole("combobox", { name: "Assign to" }).click();
    await page.getByRole("option", { name: "Max Member" }).click();
    await prisma.spaceMember.deleteMany({
      where: { spaceId: space.id, userId: member.id },
    });
    await dialog.getByRole("button", { name: "Assign" }).click();
    await expect(
      page.getByText("This person is no longer a member of the space."),
    ).toBeVisible();
    const poll = await prisma.poll.findUniqueOrThrow({
      where: { id: unassigned.id },
      select: { userId: true },
    });
    expect(poll.userId).toBeNull();
  });

  test("no date can be picked until an admin assigns the poll", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { ownerEmail, memberEmail, unassigned } = await createSpace({
      name: "pick",
      shared: true,
    });
    const { id: optionId } = await prisma.option.findFirstOrThrow({
      where: { pollId: unassigned.id },
    });
    const participant = await prisma.participant.create({
      data: {
        name: "Vera Voter",
        token: `vera-voter-${runId}`,
        pollId: unassigned.id,
      },
    });
    await prisma.vote.create({
      data: {
        participantId: participant.id,
        optionId,
        pollId: unassigned.id,
        type: "yes",
      },
    });

    // Any member of a shared space opens it, but only an admin assigns it
    const memberPage = await openPolls(browser, memberEmail);
    await memberPage.goto(`/polls/${unassigned.id}`);
    await expect(
      memberPage.getByText("Ask an admin of this space to assign it"),
    ).toBeVisible();
    await expect(
      memberPage.getByRole("button", { name: "Assign" }),
    ).toHaveCount(0);
    const pick = { name: "Pick this date" };
    await expect(memberPage.getByRole("button", pick)).toBeDisabled();

    const page = await openPolls(browser, ownerEmail);
    await page.goto("/polls?member=unassigned");
    await expect(pollLink(page, "Orphan poll")).toBeVisible();
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Assign" }).click();
    await page
      .getByRole("dialog", { name: "Assign poll" })
      .getByRole("button", { name: "Assign" })
      .click();
    await expect(page.getByText("Poll assigned")).toBeVisible();
    await expect(pollLink(page, "Orphan poll")).toHaveCount(0);

    await page.goto(`/polls/${unassigned.id}`);
    await expect(page.getByRole("button", pick)).toBeEnabled();
    await expect(page.getByText("This poll is unassigned")).toHaveCount(0);
    await page.goto(`/polls/${unassigned.id}/activity`);
    // By role, which skips the second hidden copy of the streamed page content
    // that React briefly keeps after a page load.
    await expect(
      page
        .getByRole("region", { name: "Activity" })
        .getByText("Assigned to Olive Owner"),
    ).toBeVisible();
  });
});
