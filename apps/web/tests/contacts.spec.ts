import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createUserInDb, loginWithEmail } from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createContactsSpace(name: string, names: string[]) {
  const email = `${name}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  await addContacts(space.id, names);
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

async function addContacts(spaceId: string, names: string[]) {
  await prisma.contact.createMany({
    data: names.map((name) => ({
      spaceId,
      name,
      source: "manual",
      email: `${name.toLowerCase().replace(/\s/g, "-")}@example.com`,
    })),
  });
}

// Zero padded, so the list's order by name matches the numbering.
function people(count: number) {
  return Array.from(
    { length: count },
    (_, i) => `Person ${String(i + 1).padStart(2, "0")}`,
  );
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

test("a contact can't be added or saved without a name", async ({ page }) => {
  const { email, spaceId } = await createContactsSpace("name-required", []);
  await gotoContacts(page, email);

  await page.getByRole("button", { name: "Add contact" }).first().click();
  const addDialog = page.getByRole("dialog", { name: "Add contact" });
  const addName = addDialog.getByRole("textbox", { name: "Name" });
  await expect(addName).toHaveAttribute("aria-required", "true");
  await addName.fill("   ");
  await addDialog
    .getByRole("textbox", { name: "Email" })
    .fill("jessie@example.com");
  await addDialog.getByRole("button", { name: "Add contact" }).click();
  await expect(addDialog.getByText("Name is required")).toBeVisible();

  await addName.fill("Jessie Smith");
  await addDialog.getByRole("button", { name: "Add contact" }).click();
  await expect(addDialog).toBeHidden();

  await page
    .getByRole("listitem")
    .filter({ hasText: "Jessie Smith" })
    .getByRole("button", { name: "More options" })
    .click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit contact" });
  await editDialog.getByRole("textbox", { name: "Name" }).fill("");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect(editDialog.getByText("Name is required")).toBeVisible();
  expect(await contactNames(spaceId)).toEqual(["Jessie Smith"]);
});

test("adds nothing when another tab switched space", async ({ page }) => {
  const { email, spaceId, userId } = await createContactsSpace("add-tabs", []);
  const secondSpaceId = await addSecondSpace({ userId, spaceId });
  const before = await contactNames(secondSpaceId);
  await gotoContacts(page, email);

  await page.getByRole("button", { name: "Add contact" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add contact" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Jessie Smith");
  await dialog
    .getByRole("textbox", { name: "Email" })
    .fill("jessie@example.com");

  // What switching space in another tab does.
  await prisma.spaceMember.updateMany({
    where: { userId, spaceId: secondSpaceId },
    data: { lastSelectedAt: new Date(Date.now() + 60_000) },
  });
  await dialog.getByRole("button", { name: "Add contact" }).click();

  await expect(
    page.getByText("You switched to another space. Nothing was changed."),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await contactNames(spaceId)).toEqual([]);
  expect(await contactNames(secondSpaceId)).toEqual(before);
});

test("imports contacts from a CSV file, flagging rows without a name", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("csv-import", [
    "Existing Person",
  ]);
  await gotoContacts(page, email);

  await page.getByRole("button", { name: "Import" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import contacts" });
  await dialog.getByTestId("import-contacts-input").setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "name,email",
        "Jessie Smith,jessie-import@example.com",
        ",nameless@example.com",
        "Existing Again,existing-person@example.com",
      ].join("\n"),
    ),
  });

  await expect(dialog.getByText("1 row won't be imported")).toBeVisible();
  await expect(
    dialog.getByRole("listitem").filter({ hasText: "nameless@example.com" }),
  ).toContainText("Name is missing");
  expect(await contactNames(spaceId)).toEqual(["Existing Person"]);

  await dialog.getByRole("button", { name: "Import 2 contacts" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Imported 1 contact")).toBeVisible();

  // The existing contact keeps the name someone gave it.
  expect(await contactNames(spaceId)).toEqual([
    "Existing Person",
    "Jessie Smith",
  ]);
  const imported = await prisma.contact.findFirstOrThrow({
    where: { spaceId, email: "jessie-import@example.com" },
  });
  expect(imported.source).toBe("import");
});

test.describe("Adding a participant from the poll page", () => {
  async function createPoll({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }) {
    return prisma.poll.create({
      data: {
        id: `contacts-poll-${userId}`,
        title: "Team lunch",
        userId,
        spaceId,
        options: { create: { startTime: new Date("2030-09-10T00:00:00Z") } },
        participants: {
          create: [
            { name: "Alice", email: "Alice-Poll@example.com" },
            { name: "Bob", email: "bob-poll@example.com" },
            { name: "Carol", email: null },
          ].map((participant) => ({
            ...participant,
            token: `contacts-${participant.name}-${userId}`,
          })),
        },
      },
      select: { id: true },
    });
  }

  function addToContacts(page: Page) {
    return page.getByRole("menuitem", { name: "Add to contacts" });
  }

  test("saves a participant once and keeps the name a contact has", async ({
    page,
  }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "participant-add",
      [],
    );
    await prisma.contact.create({
      data: {
        spaceId,
        name: "Robert Jones",
        email: "bob-poll@example.com",
        source: "manual",
      },
    });
    const poll = await createPoll({ spaceId, userId });
    await loginWithEmail(page, { email });
    await page.goto(`/polls/${poll.id}`);

    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await addToContacts(page).click();
    await expect(
      page.getByText("Alice-Poll@example.com added to contacts"),
    ).toBeVisible();

    await page.getByRole("button", { name: "Actions for Bob" }).click();
    await addToContacts(page).click();
    await expect(
      page.getByText("bob-poll@example.com is already a contact"),
    ).toBeVisible();

    // Contacts need an email, and Carol left none.
    await page.getByRole("button", { name: "Actions for Carol" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Copy edit link" }),
    ).toBeVisible();
    await expect(addToContacts(page)).toHaveCount(0);

    const contacts = await prisma.contact.findMany({
      where: { spaceId },
      orderBy: { name: "asc" },
      select: { name: true, email: true, source: true, createdById: true },
    });
    expect(contacts).toEqual([
      {
        name: "Alice",
        email: "alice-poll@example.com",
        source: "response",
        createdById: userId,
      },
      {
        name: "Robert Jones",
        email: "bob-poll@example.com",
        source: "manual",
        createdById: null,
      },
    ]);

    // The table view of the results has the same action in its own menu.
    await page.goto(`/polls/${poll.id}/results`);
    await page.getByRole("radio", { name: "Table" }).click();
    await page.getByRole("button", { name: "Alice" }).first().click();
    await addToContacts(page).click();
    await expect(
      page.getByText("Alice-Poll@example.com is already a contact"),
    ).toBeVisible();
  });

  async function groupMembers(spaceId: string, name: string) {
    const contacts = await prisma.contact.findMany({
      where: { spaceId, groups: { some: { group: { name } } } },
      orderBy: { name: "asc" },
      select: { name: true, email: true, source: true },
    });
    return contacts;
  }

  test("puts a participant in contact groups", async ({ page }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "participant-groups",
      [],
    );
    const bob = {
      name: "Robert Jones",
      email: "bob-poll@example.com",
      source: "manual",
    };
    const alice = {
      name: "Alice",
      email: "alice-poll@example.com",
      source: "response",
    };
    const { id: bobId } = await prisma.contact.create({
      data: { ...bob, spaceId },
    });
    await prisma.contactGroup.create({
      data: {
        spaceId,
        name: "Board",
        members: { create: { contactId: bobId } },
      },
    });
    await prisma.contactGroup.create({ data: { spaceId, name: "Choir" } });
    const poll = await createPoll({ spaceId, userId });
    await loginWithEmail(page, { email });
    await page.goto(`/polls/${poll.id}`);

    const groupsItem = page.getByRole("menuitem", { name: "Add to group" });
    const board = page.getByRole("menuitemcheckbox", { name: "Board" });
    const choir = page.getByRole("menuitemcheckbox", { name: "Choir" });
    const closeMenus = async () => {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
    };

    // Not a contact yet, so picking a group saves her too.
    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await groupsItem.click();
    await expect(board).not.toBeChecked();
    await board.click();
    await expect(
      page.getByText("Alice-Poll@example.com added to contacts"),
    ).toBeVisible();
    await expect(board).toBeChecked();
    expect(await groupMembers(spaceId, "Board")).toEqual([alice, bob]);
    await closeMenus();

    // A contact keeps their name, and stays one when taken out of a group.
    await page.getByRole("button", { name: "Actions for Bob" }).click();
    await groupsItem.click();
    await expect(board).toBeChecked();
    await choir.click();
    await expect.poll(() => groupMembers(spaceId, "Choir")).toEqual([bob]);
    await board.click();
    await expect.poll(() => groupMembers(spaceId, "Board")).toEqual([alice]);
    await expect(board).not.toBeChecked();
    await closeMenus();
    expect(await contactNames(spaceId)).toEqual(["Alice", "Robert Jones"]);

    await page.getByRole("button", { name: "Actions for Carol" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Copy edit link" }),
    ).toBeVisible();
    await expect(groupsItem).toHaveCount(0);
    await closeMenus();

    // The table view has the same menu, and the ticks survive a reload.
    await page.goto(`/polls/${poll.id}/results`);
    await page.getByRole("radio", { name: "Table" }).click();
    await page.getByRole("button", { name: "Alice" }).first().click();
    await groupsItem.click();
    await expect(board).toBeChecked();
    await expect(choir).not.toBeChecked();
  });

  test("creates a contact group with a participant in it", async ({ page }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "participant-new-group",
      [],
    );
    await prisma.contactGroup.create({ data: { spaceId, name: "Board" } });
    const poll = await createPoll({ spaceId, userId });
    await loginWithEmail(page, { email });
    await page.goto(`/polls/${poll.id}`);

    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await page.getByRole("menuitem", { name: "Add to group" }).click();
    await page.getByRole("menuitem", { name: "New group" }).click();
    const dialog = page.getByRole("dialog", { name: "New group" });
    const name = dialog.getByRole("textbox", { name: "Group name" });
    const create = dialog.getByRole("button", { name: "Create group" });
    // A name that is taken saves nobody.
    await name.fill("board");
    await create.click();
    await expect(
      dialog.getByText("A group with this name already exists"),
    ).toBeVisible();
    expect(await contactNames(spaceId)).toEqual([]);

    await name.fill("Choir");
    await create.click();
    await expect(page.getByText("1 contact added to Choir")).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await groupMembers(spaceId, "Choir")).toEqual([
      { name: "Alice", email: "alice-poll@example.com", source: "response" },
    ]);

    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await page.getByRole("menuitem", { name: "Add to group" }).click();
    await expect(
      page.getByRole("menuitemcheckbox", { name: "Choir" }),
    ).toBeChecked();
  });

  test("saves nothing when another tab switched space", async ({ page }) => {
    const { email, spaceId, userId } = await createContactsSpace(
      "participant-space",
      [],
    );
    const poll = await createPoll({ spaceId, userId });
    const secondSpaceId = await addSecondSpace({ userId, spaceId });
    const before = await contactNames(secondSpaceId);
    // Contacts aren't offered where several members work independently. The
    // reason given is still the switch.
    const member = await createUserInDb({
      email: `participant-space-member-${runId}@example.com`,
      name: "Other member",
    });
    createdUserIds.push(member.id);
    await prisma.spaceMember.create({
      data: { spaceId: secondSpaceId, userId: member.id, role: "MEMBER" },
    });
    await loginWithEmail(page, { email });
    await page.goto(`/polls/${poll.id}`);
    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await expect(addToContacts(page)).toBeVisible();

    await prisma.spaceMember.updateMany({
      where: { userId, spaceId: secondSpaceId },
      data: { lastSelectedAt: new Date(Date.now() + 60_000) },
    });
    await addToContacts(page).click();
    await expect(
      page.getByText("You switched to another space. Nothing was changed."),
    ).toBeVisible();

    expect(await contactNames(spaceId)).toEqual([]);
    expect(await contactNames(secondSpaceId)).toEqual(before);
  });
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
      people(53).filter((name) => name !== "Person 02" && name !== "Person 51"),
    );
  });

  test("deletes everything matching the search, and nothing else", async ({
    page,
  }) => {
    const other = await createContactsSpace("bulk-other", people(1));
    const { email, spaceId } = await createContactsSpace("bulk-matching", [
      ...people(55),
      "Someone Else",
    ]);
    await gotoContacts(page, email);

    await page.getByRole("searchbox").fill("person");
    await page.waitForURL(/q=person/);
    await expect(contactCheckbox(page, "Someone Else")).toBeHidden();

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 55" })
      .click();
    await contactCheckbox(page, "Person 03").click();
    await expect(bulkActions(page)).toContainText("54 selected");

    await bulkActions(page).getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("54 contacts");

    // Added by a teammate after the count was shown.
    await addContacts(spaceId, ["Late Person"]);
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("54 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual([
      "Late Person",
      "Person 03",
      "Someone Else",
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
      .getByRole("alertdialog")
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
      "Someone Else",
      "Unrelated",
    ]);
    await loginWithEmail(page, { email });
    await page.goto("/contacts?q=person");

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
      where: { spaceId, name: "Someone Else" },
      data: { name: "Renamed Person", updatedAt: new Date(0) },
    });
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toContainText("4 contacts");
    expect(await contactNames(spaceId)).toHaveLength(5);

    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("4 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual(["Unrelated"]);
  });

  test("keeps a contact edited into the search after the list was read", async ({
    page,
  }) => {
    const { email, spaceId } = await createContactsSpace("bulk-edited", [
      ...people(3),
      "Someone Else",
    ]);
    await loginWithEmail(page, { email });
    await page.goto("/contacts?q=person");

    await contactCheckbox(page, "Person 01").click();
    await bulkActions(page)
      .getByRole("button", { name: "Select all 3" })
      .click();
    await bulkActions(page).getByRole("button", { name: "Delete" }).click();

    // One contact leaves as another joins, so the count alone looks right.
    await prisma.contact.deleteMany({ where: { spaceId, name: "Person 03" } });
    await prisma.contact.updateMany({
      where: { spaceId, name: "Someone Else" },
      data: { name: "Renamed Person" },
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete" })
      .click();

    await expect(page.getByText("2 contacts deleted")).toBeVisible();
    expect(await contactNames(spaceId)).toEqual(["Renamed Person"]);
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
