import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";

test("FIFO waitlist on a full slot", async ({ browser }) => {
  const id = `waitlist-ui-${randomUUID()}`;
  const optionId = `${id}-option`;
  const tokens = [randomUUID(), randomUUID(), randomUUID()];
  const contexts = await Promise.all(
    [0, 1, 2].map(() => browser.newContext({ locale: "en-US" })),
  );
  try {
    await prisma.poll.create({
      data: {
        id,
        title: "Synthetic waitlist UI",
        kind: "time",
        timeZone: "UTC",
        maxParticipantsPerOption: 1,
        options: {
          create: {
            id: optionId,
            startTime: new Date(Date.now() + 864000000),
            duration: 60,
          },
        },
      },
    });
    for (const [index, name] of ["Alice", "Bob", "Carine"].entries()) {
      await prisma.participant.create({
        data: {
          pollId: id,
          name,
          token: tokens[index],
          votes: {
            create: { pollId: id, optionId, type: index === 0 ? "yes" : "no" },
          },
        },
      });
    }
    const [alice, bob, carine] = await Promise.all(
      contexts.map((context) => context.newPage()),
    );
    await bob.goto(`/invite/${id}?token=${tokens[1]}`);
    await expect(
      bob.getByRole("button", { name: "Join waitlist" }),
    ).toBeVisible();
    await bob.getByRole("button", { name: "Join waitlist" }).click();
    await expect(bob.getByText("Waiting", { exact: true })).toBeVisible();
    await carine.goto(`/invite/${id}?token=${tokens[2]}`);
    await carine.getByRole("button", { name: "Join waitlist" }).click();
    await expect(carine.getByText("Waiting", { exact: true })).toBeVisible();
    await alice.goto(`/invite/${id}?token=${tokens[0]}`);
    const option = alice
      .getByRole("main")
      .locator("fieldset:has(input[type=radio])")
      .first();
    await option.getByRole("radio", { name: "No", exact: true }).focus();
    await alice.keyboard.press("Space");
    await alice.getByRole("button", { name: "Save changes" }).click();
    await expect
      .poll(() =>
        prisma.vote.count({
          where: { pollId: id, type: "yes", participant: { name: "Bob" } },
        }),
      )
      .toBe(1);
    await bob.reload();
    await expect(bob.getByText("Waiting", { exact: true })).toHaveCount(0);
    await expect(
      bob
        .getByRole("main")
        .locator("fieldset:has(input[type=radio])")
        .first()
        .getByRole("radio", { name: "Yes", exact: true }),
    ).toBeChecked();
    await carine.reload();
    await expect(carine.getByText("Waiting", { exact: true })).toBeVisible();
    await expect
      .poll(() => prisma.waitlistEntry.count({ where: { optionId } }))
      .toBe(1);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await prisma.poll.deleteMany({ where: { id } });
  }
});

test("a new visitor saves one response before joining", async ({ browser }) => {
  const id = `waitlist-new-${randomUUID()}`;
  const optionId = `${id}-option`;
  const context = await browser.newContext({ locale: "en-US" });
  try {
    await prisma.poll.create({
      data: {
        id,
        title: "Synthetic new participant",
        kind: "time",
        timeZone: "UTC",
        maxParticipantsPerOption: 1,
        options: {
          create: {
            id: optionId,
            startTime: new Date(Date.now() + 864000000),
            duration: 60,
          },
        },
      },
    });
    await prisma.participant.create({
      data: {
        pollId: id,
        name: "Alice",
        token: randomUUID(),
        votes: { create: { pollId: id, optionId, type: "yes" } },
      },
    });
    const page = await context.newPage();
    await page.goto(`/invite/${id}`);
    await expect(page.getByText(/first save a response/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Join waitlist" }),
    ).toHaveCount(0);
    const option = page
      .getByRole("main")
      .locator("fieldset:has(input[type=radio])")
      .first();
    await option.getByRole("radio", { name: "No", exact: true }).focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Name").fill("Bob");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(
      page.getByRole("heading", { name: "Thanks, Bob" }),
    ).toBeVisible({ timeout: 60000 });
    await expect(
      page.getByRole("button", { name: "Join waitlist" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Join waitlist" }).click();
    await expect(page.getByText("Waiting", { exact: true })).toBeVisible();
    expect(
      await prisma.participant.count({ where: { pollId: id, name: "Bob" } }),
    ).toBe(1);
    expect(await prisma.waitlistEntry.count({ where: { optionId } })).toBe(1);
  } finally {
    await context.close();
    await prisma.poll.deleteMany({ where: { id } });
  }
});
