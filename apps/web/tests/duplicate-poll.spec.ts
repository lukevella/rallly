import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import {
  createUserInDb,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

/**
 * A duplicate keeps how its times are shown: a pinned zone stays pinned, and
 * a legacy poll's floating wall times stay floating rather than turning into
 * instants that shift per viewer.
 */

const HOST_EMAIL = "duplicate-poll-host@rallly.co";
const YEAR = new Date().getFullYear() + 1;

async function cleanup() {
  await prisma.poll.deleteMany({
    where: { user: { email: HOST_EMAIL } },
  });
  await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
}

test.describe("duplicate poll", () => {
  test.beforeEach(cleanup);
  test.afterAll(cleanup);

  const cases = [
    {
      name: "keeps a pinned zone",
      zones: {
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
        floating: false,
      },
    },
    {
      name: "keeps floating times floating",
      zones: { timeZone: null, displayTimeZone: null, floating: true },
    },
  ];

  for (const { name, zones } of cases) {
    test(name, async ({ page }) => {
      const user = await createUserInDb({
        email: HOST_EMAIL,
        name: "Duplicate Host",
      });
      const space = await prisma.space.findFirstOrThrow({
        where: { ownerId: user.id },
      });
      await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });
      const poll = await prisma.poll.create({
        data: {
          id: `duplicate-poll-${Date.now()}`,
          title: "Original poll",
          userId: user.id,
          spaceId: space.id,
          kind: "time",
          ...zones,
          options: {
            create: {
              startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
              duration: 60,
            },
          },
        },
      });

      await loginWithEmail(page, { email: HOST_EMAIL });
      await page.goto(`/polls/${poll.id}`);
      await page.getByRole("button", { name: "Poll options" }).click();
      await page.getByRole("menuitem", { name: "Duplicate" }).click();
      await page.getByLabel("Title").fill("Duplicated poll");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Duplicate" })
        .click();
      await expect(
        page.getByRole("heading", { name: "Duplicated poll" }).first(),
      ).toBeVisible();

      const copy = await prisma.poll.findFirstOrThrow({
        where: { userId: user.id, title: "Duplicated poll" },
        select: { timeZone: true, displayTimeZone: true, floating: true },
      });
      expect(copy).toEqual(zones);
    });
  }
});
