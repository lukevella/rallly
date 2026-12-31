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
// open and delete it, also while members only see their own polls.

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

  return { ownerEmail, memberEmail, unassigned };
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
});
