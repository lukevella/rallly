import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { deleteAllMessages, loginWithEmail } from "@rallly/test-helpers";
import { docsImagePath } from "./helpers";

/** The screenshots in docs/workflow/contacts.mdx. */

const organizer = {
  id: "docs-contacts-user",
  email: "docs-contacts@rallly.co",
  name: "Jessie Smith",
};
const spaceId = "docs-contacts-space";
const pollId = "docs-contacts-poll";

const groups = {
  "Book club": ["Chloe Bennett", "Emma Davis", "Noah Martin", "Sofia Rossi"],
  Volunteers: ["Daniel Kim", "Emma Davis", "Hannah Clark", "Lucas Meyer"],
};

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

// Dev routes compile on first hit.
test.describe.configure({ timeout: 240_000 });

async function deleteOrganizer() {
  // Cascades through the space, its contacts and its polls.
  await prisma.user.deleteMany({ where: { id: organizer.id } });
}

test.beforeAll(async () => {
  await deleteOrganizer();
  await prisma.user.create({
    data: {
      ...organizer,
      emailVerified: true,
      spaces: { create: { id: spaceId, name: "Personal", tier: "pro" } },
      memberOf: {
        create: { id: `${spaceId}-member`, spaceId, role: "ADMIN" },
      },
    },
  });

  const names = [
    ...new Set([...Object.values(groups).flat(), "Olivia Brown", "Priya Shah"]),
  ];
  const contacts = await prisma.contact.createManyAndReturn({
    data: names.map((name) => ({
      spaceId,
      name,
      email: `${name.split(" ")[0].toLowerCase()}@example.com`,
      source: "manual",
      createdById: organizer.id,
    })),
  });
  for (const [name, members] of Object.entries(groups)) {
    await prisma.contactGroup.create({
      data: {
        spaceId,
        name,
        members: {
          create: contacts
            .filter((contact) => members.includes(contact.name))
            .map(({ id }) => ({ contactId: id })),
        },
      },
    });
  }

  await prisma.poll.create({
    data: {
      id: pollId,
      title: "Book club meetup",
      userId: organizer.id,
      spaceId,
      status: "open",
      timeZone: "America/New_York",
      options: {
        create: [{ startTime: new Date(Date.now() + 7 * 864e5), duration: 60 }],
      },
    },
  });
});

test.afterAll(deleteOrganizer);

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  // The loading bar, dialogs and lists fade.
  await page.waitForTimeout(1000);
}

async function expectRecipients(dialog: Locator, count: number) {
  await expect(
    dialog.getByRole("button", { name: `Send ${count} invites` }),
  ).toBeVisible();
}

test("contacts and inviting a group", async ({ page }) => {
  await deleteAllMessages();
  await loginWithEmail(page, { email: organizer.email });

  await page.goto("/contacts");
  await page.getByText("Priya Shah").first().waitFor();
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/contacts") });

  await page.goto(`/polls/${pollId}`);
  await page.getByRole("button", { name: "Invite by email" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Invite by email" });
  await dialog.getByLabel("Email addresses").fill("book");
  const group = page.getByRole("option", { name: /Book club/ });
  await group.waitFor();
  await settle(page);
  await page.screenshot({ path: docsImagePath("workflow/invite-group") });

  // The page says choosing a group adds everyone in it.
  await group.click();
  await expectRecipients(dialog, groups["Book club"].length);
});
