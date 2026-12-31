import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  createUserInDb,
  fromNow,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

// Admins can hand a poll, event or event type to another member while its
// owner is still in the space.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];
const createdSpaceIds: string[] = [];

async function createSpace({
  name,
  shared,
}: {
  name: string;
  shared: boolean;
}) {
  const [owner, max, nina] = await Promise.all(
    ["Olive Owner", "Max Member", "Nina Next"].map((userName, i) =>
      createUserInDb({
        email: `reassign-${name}-${i}-${runId}@example.com`,
        name: userName,
      }),
    ),
  );
  createdUserIds.push(owner.id, max.id, nina.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: owner.id },
  });
  createdSpaceIds.push(space.id);
  await upgradeSpaceToPro({ spaceId: space.id, userId: owner.id, seats: 3 });
  await prisma.space.update({ where: { id: space.id }, data: { shared } });
  await prisma.spaceMember.createMany({
    data: [max, nina].map(({ id }) => ({
      spaceId: space.id,
      userId: id,
      role: "MEMBER" as const,
      // Makes this the member's active space
      lastSelectedAt: fromNow({ days: 1 }),
    })),
  });
  return { space, owner, max, nina };
}

async function createScheduledPoll({
  spaceId,
  organizerId,
  hostId,
}: {
  spaceId: string;
  organizerId: string;
  hostId: string;
}) {
  const event = await prisma.scheduledEvent.create({
    data: {
      uid: `${randomUUID()}@rallly.co`,
      title: "Team lunch",
      userId: hostId,
      spaceId,
      start: fromNow({ days: 1, startOfHour: true }),
      end: fromNow({ days: 1, hours: 1, startOfHour: true }),
    },
  });
  const poll = await prisma.poll.create({
    data: {
      id: randomUUID().slice(0, 12),
      title: "Team lunch",
      spaceId,
      userId: organizerId,
      kind: "time",
      status: "scheduled",
      events: { connect: { id: event.id } },
    },
  });
  return { event, poll };
}

async function getOwners({
  poll,
  event,
}: {
  poll: { id: string };
  event: { id: string };
}) {
  const [{ userId: organizerId }, { userId: hostId }] = await Promise.all([
    prisma.poll.findUniqueOrThrow({ where: { id: poll.id } }),
    prisma.scheduledEvent.findUniqueOrThrow({ where: { id: event.id } }),
  ]);
  return { organizerId, hostId };
}

async function login(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await loginWithEmail(page, { email });
  await page.goto(path);
  return page;
}

async function reassign(page: Page, title: string, to: string) {
  await page.getByRole("menuitem", { name: "Reassign" }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await dialog.getByRole("combobox", { name: "Assign to" }).click();
  await page.getByRole("option", { name: to }).click();
  await dialog.getByRole("button", { name: "Reassign" }).click();
  return dialog;
}

test.afterAll(async () => {
  await prisma.poll.deleteMany({ where: { spaceId: { in: createdSpaceIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test.describe("Reassigning content", () => {
  test("the owner reassigns a member's poll, and its event goes along", async ({
    browser,
  }) => {
    const { space, owner, max, nina } = await createSpace({
      name: "poll",
      shared: true,
    });
    const content = await createScheduledPoll({
      spaceId: space.id,
      organizerId: max.id,
      hostId: max.id,
    });
    const page = await login(browser, owner.email, `/polls/${content.poll.id}`);
    await page.getByRole("button", { name: "Poll options" }).click();
    await page.getByRole("menuitem", { name: "Reassign" }).click();
    const dialog = page.getByRole("dialog", { name: "Reassign poll" });
    await expect(dialog.getByText("Guests won't be notified.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Assign to" }).click();
    // Not to the member who has it already
    await expect(
      page.getByRole("option", { name: "Olive Owner" }),
    ).toBeVisible();
    await expect(page.getByRole("option", { name: "Max Member" })).toHaveCount(
      0,
    );
    await page.getByRole("option", { name: "Nina Next" }).click();
    await dialog.getByRole("button", { name: "Reassign" }).click();
    await expect(page.getByText("Poll assigned")).toBeVisible();

    expect(await getOwners(content)).toEqual({
      organizerId: nina.id,
      hostId: nina.id,
    });
    const activity = await prisma.pollActivity.findFirstOrThrow({
      where: { pollId: content.poll.id, type: "poll_organizer_changed" },
    });
    expect(activity.userId).toBe(owner.id);
    expect(activity.payload).toEqual({
      from: { id: max.id, name: "Max Member" },
      to: { id: nina.id, name: "Nina Next" },
      reason: "assigned",
    });
  });

  test("an event leaves a poll with another organizer alone", async ({
    browser,
  }) => {
    const { space, owner, max, nina } = await createSpace({
      name: "event",
      shared: true,
    });
    const content = await createScheduledPoll({
      spaceId: space.id,
      organizerId: owner.id,
      hostId: max.id,
    });
    const page = await login(browser, owner.email, "/");
    await page.getByRole("button", { name: "More options" }).click();
    await reassign(page, "Reassign event", "Nina Next");
    await expect(page.getByText("Event assigned")).toBeVisible();
    expect(await getOwners(content)).toEqual({
      organizerId: owner.id,
      hostId: nina.id,
    });
  });

  test("is refused when the owner changed in the meantime", async ({
    browser,
  }) => {
    const { space, owner, max, nina } = await createSpace({
      name: "stale",
      shared: true,
    });
    const content = await createScheduledPoll({
      spaceId: space.id,
      organizerId: max.id,
      hostId: max.id,
    });
    const page = await login(browser, owner.email, "/polls?status=scheduled");
    await page.getByRole("button", { name: "More options" }).click();
    await prisma.poll.update({
      where: { id: content.poll.id },
      data: { userId: nina.id },
    });
    await reassign(page, "Reassign poll", "Olive Owner");
    await expect(
      page.getByText("Someone else has just reassigned this."),
    ).toBeVisible();
    expect(await getOwners(content)).toEqual({
      organizerId: nina.id,
      hostId: max.id,
    });
  });

  test("a member can't reassign, not even their own", async ({ browser }) => {
    const { space, max } = await createSpace({ name: "member", shared: true });
    await createScheduledPoll({
      spaceId: space.id,
      organizerId: max.id,
      hostId: max.id,
    });
    const page = await login(browser, max.email, "/polls?status=scheduled");
    await page.getByRole("button", { name: "More options" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Copy link" }),
    ).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Reassign" })).toHaveCount(
      0,
    );
  });

  test("without collaboration an admin can hand over their own poll", async ({
    browser,
  }) => {
    const { space, owner, nina } = await createSpace({
      name: "private",
      shared: false,
    });
    const content = await createScheduledPoll({
      spaceId: space.id,
      organizerId: owner.id,
      hostId: owner.id,
    });
    const page = await login(browser, owner.email, `/polls/${content.poll.id}`);
    await page.getByRole("button", { name: "Poll options" }).click();
    await reassign(page, "Reassign poll", "Nina Next");
    // The poll is out of their reach now
    await expect(page).toHaveURL(/\/polls$/);
    expect(await getOwners(content)).toEqual({
      organizerId: nina.id,
      hostId: nina.id,
    });
  });

  test("removing a member spares what is being reassigned", async ({
    browser,
  }) => {
    const { space, owner, max, nina } = await createSpace({
      name: "race",
      shared: true,
    });
    const ids = { spaceId: space.id, organizerId: max.id, hostId: max.id };
    const moving = await createScheduledPoll(ids);
    const staying = await createScheduledPoll(ids);

    const page = await login(browser, owner.email, "/members");
    await page
      .getByRole("listitem")
      .filter({ hasText: max.email })
      .getByRole("button", { name: "More options" })
      .click();
    await page.getByRole("menuitem", { name: "Remove member" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Delete/ }).click();

    // Reassigned, but not committed until the removal waits for it
    await prisma.$transaction(
      async (tx) => {
        await tx.poll.update({
          where: { id: moving.poll.id },
          data: { userId: nina.id },
        });
        await tx.scheduledEvent.update({
          where: { id: moving.event.id },
          data: { userId: nina.id },
        });
        await dialog.getByRole("button", { name: "Remove member" }).click();
        await expect
          .poll(async () => {
            const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
              SELECT count(*)::int AS count FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
            `;
            return count;
          })
          .toBeGreaterThan(0);
      },
      { timeout: 20_000 },
    );
    await expect(page.getByText("Member removed successfully")).toBeVisible();

    expect(await getOwners(moving)).toEqual({
      organizerId: nina.id,
      hostId: nina.id,
    });
    const getState = async ({ poll, event }: typeof moving) => {
      const [{ deleted }, { status, deletedAt }] = await Promise.all([
        prisma.poll.findUniqueOrThrow({ where: { id: poll.id } }),
        prisma.scheduledEvent.findUniqueOrThrow({ where: { id: event.id } }),
      ]);
      return { deleted, status, isEventDeleted: deletedAt !== null };
    };
    expect(await getState(moving)).toEqual({
      deleted: false,
      status: "confirmed",
      isEventDeleted: false,
    });
    expect(await getState(staying)).toEqual({
      deleted: true,
      status: "canceled",
      isEventDeleted: true,
    });
  });
});
