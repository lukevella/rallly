import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createUserInDb, loginWithEmail } from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createContactsSpace(
  name: string,
  contacts: { name: string; source: "invite" | "manual" }[],
) {
  const email = `${name}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  await addContacts(space.id, contacts);
  return { email, spaceId: space.id, userId: user.id };
}

/** Another space of the same user, which isn't the active one. */
async function addSecondSpace({
  userId,
  spaceId,
}: {
  userId: string;
  spaceId: string;
}) {
  await prisma.spaceMember.updateMany({
    where: { userId, spaceId },
    data: { lastSelectedAt: new Date() },
  });
  const space = await prisma.space.create({
    data: {
      name: "Second space",
      ownerId: userId,
      tier: "hobby",
      members: {
        create: { userId, role: "ADMIN", lastSelectedAt: new Date(0) },
      },
    },
  });
  await addContacts(space.id, people(4));
  return space.id;
}

async function addContacts(
  spaceId: string,
  contacts: { name: string; source: "invite" | "manual" }[],
) {
  await prisma.contact.createMany({
    data: contacts.map(({ name, source }) => ({
      spaceId,
      name,
      source,
      email: `${name.toLowerCase().replace(/\s/g, "-")}@example.com`,
    })),
  });
}

// Zero padded, so the list's order by name matches the numbering.
function people(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    name: `Person ${String(i + 1).padStart(2, "0")}`,
    source: "invite" as const,
  }));
}

async function contactNames(spaceId: string) {
  const contacts = await prisma.contact.findMany({
    where: { spaceId },
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return contacts.map((contact) => contact.name);
}

function contactCheckbox(page: Page, name: string) {
  return page
    .locator("#main-content")
    .getByRole("checkbox", { name: `Select ${name}` });
}

function bulkActions(page: Page) {
  return page.getByRole("group", { name: "Bulk actions" });
}

async function gotoContacts(page: Page, email: string) {
  await loginWithEmail(page, { email });
  await page.goto("/contacts");
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
}

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test.describe("Deleting contacts in bulk", () => {
  test("deletes ticked contacts across pages", async ({ page }) => {
    const { email, spaceId } = await createContactsSpace(
      "bulk-pages",
      people(53),
    );
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 02").click();
    await page.getByRole("link", { name: "Next" }).click();
    await contactCheckbox(page, "Person 51").click();
    await expect(bulkActions(page)).toContainText("2 selected");

    await bulkActions(page).getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("2 contacts");
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("2 contacts deleted")).toBeVisible();
    await expect(bulkActions(page)).toBeHidden();
    await expect(contactCheckbox(page, "Person 51")).toBeHidden();
    expect(await contactNames(spaceId)).toEqual(
      people(53)
        .map((person) => person.name)
        .filter((name) => name !== "Person 02" && name !== "Person 51"),
    );
  });

  test("deletes everything matching the filter, and nothing else", async ({
    page,
  }) => {
    const other = await createContactsSpace("bulk-other", people(1));
    const { email, spaceId } = await createContactsSpace("bulk-filter", [
      ...people(55),
      { name: "Manual One", source: "manual" },
      { name: "Manual Two", source: "manual" },
    ]);
    await gotoContacts(page, email);

    await page.getByRole("button", { name: "Filter" }).click();
    await page.getByRole("menuitem", { name: "Source" }).click();
    await page.getByRole("menuitemradio", { name: "Invite" }).click();
    await page.keyboard.press("Escape");
    await page.waitForURL(/source=invite/);
    await expect(contactCheckbox(page, "Manual One")).toBeHidden();

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 55" })
      .click();
    await contactCheckbox(page, "Person 03").click();
    await expect(bulkActions(page)).toContainText("54 selected");

    await bulkActions(page).getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("54 contacts");

    // Arrives after the count was shown, as from a teammate's invite.
    await addContacts(spaceId, [{ name: "Late Arrival", source: "invite" }]);
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("54 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual([
      "Late Arrival",
      "Manual One",
      "Manual Two",
      "Person 03",
    ]);
    expect(await contactNames(other.spaceId)).toEqual(["Person 01"]);
  });

  test("keeps keyboard focus on the page after deleting every contact", async ({
    page,
  }) => {
    const { email } = await createContactsSpace("bulk-empty", people(3));
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    await expect(page.getByText("No contacts yet")).toBeVisible();
    await expect(page.locator("[data-slot=list-selection-area]")).toBeFocused();
  });

  test("clears the selection when the search changes", async ({ page }) => {
    const { email } = await createContactsSpace("bulk-search", people(3));
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await expect(bulkActions(page)).toBeVisible();

    await page.getByRole("searchbox").fill("Person 0");
    await page.waitForURL(/q=Person/);
    await expect(bulkActions(page)).toBeHidden();
    await expect(contactCheckbox(page, "Person 01")).not.toBeChecked();
  });

  test("a contact deleted from its own menu leaves the selection", async ({
    page,
  }) => {
    const { email } = await createContactsSpace("bulk-forget", people(3));
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await contactCheckbox(page, "Person 02").click();
    await page
      .getByRole("listitem")
      .filter({ hasText: "Person 01" })
      .getByRole("button", { name: "More options" })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    await expect(contactCheckbox(page, "Person 01")).toBeHidden();
    await expect(bulkActions(page)).toContainText("1 selected");
  });

  test("deletes nothing when another tab switched space", async ({ page }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "bulk-tabs",
      people(3),
    );
    const secondSpaceId = await addSecondSpace({ userId, spaceId });
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();

    // What switching space in another tab does.
    await prisma.spaceMember.updateMany({
      where: { userId, spaceId: secondSpaceId },
      data: { lastSelectedAt: new Date(Date.now() + 1000) },
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    await expect(
      page.getByText("You switched to another space. Nothing was deleted."),
    ).toBeVisible();
    await expect(bulkActions(page)).toBeHidden();
    expect(await contactNames(spaceId)).toHaveLength(3);
    expect(await contactNames(secondSpaceId)).toHaveLength(4);
  });

  test("clears the selection when the space changes", async ({ page }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "bulk-switch",
      people(3),
    );
    await addSecondSpace({ userId, spaceId });
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();

    await page.getByRole("button", { name: "Personal" }).click();
    await page.getByRole("menuitemradio", { name: "Second space" }).click();
    await expect(contactCheckbox(page, "Person 04")).toBeVisible();
    await expect(contactCheckbox(page, "Person 04")).not.toBeChecked();
    await expect(bulkActions(page)).toBeHidden();
  });

  test("asks again when more contacts match than were confirmed", async ({
    page,
  }) => {
    const { email, spaceId } = await createContactsSpace("bulk-count", [
      ...people(3),
      { name: "Manual One", source: "manual" },
      { name: "Manual Two", source: "manual" },
    ]);
    await loginWithEmail(page, { email });
    await page.goto("/contacts?source=invite");

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("3 contacts");

    // One more match that looks older than the list, as it can when the
    // server that saved it has a slow clock.
    await prisma.contact.updateMany({
      where: { spaceId, name: "Manual One" },
      data: { source: "invite", updatedAt: new Date(0) },
    });
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toContainText("4 contacts");
    expect(await contactNames(spaceId)).toHaveLength(5);

    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("4 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual(["Manual Two"]);
  });

  test("keeps a contact edited into the filter after the list was read", async ({
    page,
  }) => {
    const { email, spaceId } = await createContactsSpace("bulk-edited", [
      ...people(3),
      { name: "Manual One", source: "manual" },
    ]);
    await loginWithEmail(page, { email });
    await page.goto("/contacts?source=invite");

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();

    // One contact leaves as another joins, so the count alone looks right.
    await prisma.contact.deleteMany({ where: { spaceId, name: "Person 03" } });
    await prisma.contact.updateMany({
      where: { spaceId, name: "Manual One" },
      data: { source: "invite" },
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    await expect(page.getByText("2 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual(["Manual One"]);
  });

  test("keeps the confirmation open while deleting", async ({ page }) => {
    const { email } = await createContactsSpace("bulk-pending", people(3));
    await gotoContacts(page, email);

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();

    let finishDelete = () => {};
    const held = new Promise<void>((resolve) => {
      finishDelete = resolve;
    });
    await page.route("**/contacts*", async (route) => {
      if (route.request().method() === "POST") {
        await held;
      }
      await route.continue();
    });
    const dialog = page.getByRole("dialog");
    const request = page.waitForRequest((r) => r.method() === "POST");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await request;

    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();

    finishDelete();
    await expect(page.getByText("1 contact deleted")).toBeVisible();
    await expect(dialog).toBeHidden();
  });
});
