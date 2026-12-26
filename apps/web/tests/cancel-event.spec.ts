import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  createUserInDb,
  fromNow,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createUser(name: string) {
  const email = `${name.toLowerCase().replace(/\s/g, "-")}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  return { user, email };
}

test.describe("Canceling an event", () => {
  test.afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  test("only the creator can cancel an event in a collaborative space", async ({
    browser,
  }) => {
    const owner = await createUser("Cancel Owner");
    const admin = await createUser("Cancel Admin");
    const member = await createUser("Cancel Member");
    const creator = await createUser("Cancel Creator");

    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: owner.user.id },
    });
    await upgradeSpaceToPro({
      spaceId: space.id,
      userId: owner.user.id,
      seats: 4,
    });
    await prisma.space.update({
      where: { id: space.id },
      data: { shared: true },
    });
    await prisma.spaceMember.createMany({
      data: [
        { spaceId: space.id, userId: admin.user.id, role: "ADMIN" },
        { spaceId: space.id, userId: member.user.id, role: "MEMBER" },
        { spaceId: space.id, userId: creator.user.id, role: "MEMBER" },
      ],
    });
    const title = `Team sync ${runId}`;
    const event = await prisma.scheduledEvent.create({
      data: {
        uid: `${randomUUID()}@rallly.co`,
        userId: creator.user.id,
        spaceId: space.id,
        title,
        start: fromNow({ days: 1, startOfHour: true }),
        end: fromNow({ days: 2, startOfHour: true }),
      },
    });

    const openEventMenu = async (email: string) => {
      const page = await (await browser.newContext()).newPage();
      await loginWithEmail(page, { email });
      await page.goto("/");
      // Scoped to main: the streamed copy of the list can briefly outlive the
      // reveal in a hidden node outside it.
      await expect(page.getByRole("main").getByText(title)).toBeVisible();
      await page.getByRole("button", { name: "More options" }).click();
      await expect(
        page.getByRole("menuitem", { name: "Add to calendar" }),
      ).toBeVisible();
      return page;
    };

    // Neither role nor ownership of the space grants cancellation.
    for (const { email } of [owner, admin, member]) {
      const page = await openEventMenu(email);
      await expect(
        page.getByRole("menuitem", { name: "Cancel event" }),
      ).toHaveCount(0);
      await page.context().close();
    }

    const page = await openEventMenu(creator.email);
    await page.getByRole("menuitem", { name: "Cancel event" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Cancel event" }).click();
    await expect(
      page.getByText("Event canceled", { exact: true }),
    ).toBeVisible();

    const { status } = await prisma.scheduledEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(status).toBe("canceled");
    await page.context().close();
  });

  // The flag is read in the browser here: a full page load would show the
  // server's answer instead.
  test("the events list offers the event page link after an in-app navigation", async ({
    page,
  }) => {
    const { user, email } = await createUser("Link Creator");
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    const title = `Workshop ${runId}`;
    await prisma.scheduledEvent.create({
      data: {
        uid: `${randomUUID()}@rallly.co`,
        userId: user.id,
        spaceId: space.id,
        title,
        start: fromNow({ days: 1, startOfHour: true }),
        end: fromNow({ days: 2, startOfHour: true }),
      },
    });

    await loginWithEmail(page, { email });
    await page.goto("/polls");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  });
});
