import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { createContact } from "@/features/contact/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";
import { createUserInDb, loginWithEmail } from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createContactsSpace(name: string, names: string[]) {
  const email = `groups-${name}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  await prisma.contact.createMany({
    data: names.map((contactName) => ({
      spaceId: space.id,
      name: contactName,
      source: "manual",
      email: emailFor(contactName),
    })),
  });
  return { email, spaceId: space.id, userId: user.id };
}

function emailFor(name: string) {
  return `${name.toLowerCase().replace(/\s/g, "-")}@example.com`;
}

function people(count: number) {
  return Array.from(
    { length: count },
    (_, i) => `Person ${String(i + 1).padStart(2, "0")}`,
  );
}

async function createGroup(spaceId: string, name: string, members: string[]) {
  const contacts = await prisma.contact.findMany({
    where: { spaceId, name: { in: members } },
    select: { id: true },
  });
  return prisma.contactGroup.create({
    data: {
      spaceId,
      name,
      members: { create: contacts.map(({ id }) => ({ contactId: id })) },
    },
  });
}

async function memberNames(spaceId: string, groupName: string) {
  const contacts = await prisma.contact.findMany({
    where: { spaceId, groups: { some: { group: { name: groupName } } } },
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return contacts.map(({ name }) => name);
}

function contactCheckbox(page: Page, name: string) {
  return page
    .locator("#main-content")
    .getByRole("checkbox", { name: `Select ${name}` });
}

function bulkActions(page: Page) {
  return page.getByRole("group", { name: "Bulk actions" });
}

function groupRow(page: Page, name: string) {
  return page.getByRole("listitem").filter({ hasText: name });
}

async function openGroupFilter(page: Page) {
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitem", { name: "Group", exact: true }).click();
}

async function closeMenus(page: Page) {
  // The submenu, then the menu.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

function activeFilters(page: Page) {
  return page.getByRole("list", { name: "Active filters" });
}

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("creates, renames and deletes a group, keeping its contacts", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("manage", people(3));
  await createGroup(spaceId, "Board", []);
  await loginWithEmail(page, { email });
  await page.goto("/contacts");

  await page.getByRole("link", { name: "Groups" }).click();
  await page.waitForURL("**/contacts/groups");
  await expect(groupRow(page, "Board")).toContainText("0 contacts");
  await page.getByRole("button", { name: "New group" }).click();
  const createDialog = page.getByRole("dialog", { name: "New group" });
  const name = createDialog.getByRole("textbox", { name: "Group name" });
  // Unique within the space, whatever the case.
  await name.fill("board");
  await createDialog.getByRole("button", { name: "Create group" }).click();
  await expect(
    createDialog.getByText("A group with this name already exists"),
  ).toBeVisible();
  await name.fill("Committee");
  await createDialog.getByRole("button", { name: "Create group" }).click();

  // A row opens the contacts in the group.
  await page.getByRole("link", { name: "Committee" }).click();
  await expect(activeFilters(page)).toContainText("Committee");
  await expect(page.getByText("No one in this group yet")).toBeVisible();

  await page.getByRole("button", { name: "Add contact" }).first().click();
  const addDialog = page.getByRole("dialog", { name: "Add contact" });
  await addDialog.getByRole("textbox", { name: "Name" }).fill("Jessie Smith");
  await addDialog
    .getByRole("textbox", { name: "Email" })
    .fill("jessie@example.com");
  await addDialog.getByRole("button", { name: "Add contact" }).click();
  await expect(contactCheckbox(page, "Jessie Smith")).toBeVisible();
  expect(await memberNames(spaceId, "Committee")).toEqual(["Jessie Smith"]);

  await page.getByRole("link", { name: "Groups" }).click();
  await page.waitForURL("**/contacts/groups");
  const row = groupRow(page, "Committee");
  await expect(row).toContainText("1 contact");
  await row.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Rename group" }).click();
  const renameDialog = page.getByRole("dialog", { name: "Rename group" });
  await renameDialog
    .getByRole("textbox", { name: "Group name" })
    .fill("Social committee");
  await renameDialog.getByRole("button", { name: "Save" }).click();
  const renamed = groupRow(page, "Social committee");
  await renamed.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Delete group" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete group" })
    .getByRole("button", { name: "Delete" })
    .click();

  await expect(renamed).toBeHidden();
  await expect(groupRow(page, "Board")).toBeVisible();
  expect(await prisma.contact.count({ where: { spaceId } })).toBe(4);
});

test("searches groups by name", async ({ page }) => {
  const { email, spaceId } = await createContactsSpace("search", people(1));
  await createGroup(spaceId, "Board", []);
  await createGroup(spaceId, "Social committee", []);
  await loginWithEmail(page, { email });
  await page.goto("/contacts/groups");

  const search = page.getByPlaceholder("Search groups by name...");
  await search.fill("COMM");
  await expect(groupRow(page, "Board")).toBeHidden();
  await expect(groupRow(page, "Social committee")).toBeVisible();

  await search.fill("nobody");
  await expect(page.getByText("No groups found")).toBeVisible();

  await search.fill("");
  await expect(groupRow(page, "Board")).toBeVisible();
});

test("adds contacts to groups in bulk and takes them out again", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("bulk", [
    ...people(53),
    "Someone Else",
  ]);
  await createGroup(spaceId, "Board", ["Person 01"]);
  await loginWithEmail(page, { email });
  await page.goto("/contacts?q=person");

  await contactCheckbox(page, "Person 01").click();
  await bulkActions(page)
    .getByRole("button", { name: "Select all 53" })
    .click();
  await contactCheckbox(page, "Person 02").click();
  await bulkActions(page).getByRole("button", { name: "Add to group" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();
  // Person 01 was in it already.
  await expect(page.getByText("51 contacts added to Board")).toBeVisible();
  await expect(bulkActions(page)).toBeHidden();
  expect(await memberNames(spaceId, "Board")).toEqual(
    people(53).filter((name) => name !== "Person 02"),
  );

  // A contact can be in several groups.
  await contactCheckbox(page, "Person 01").click();
  await contactCheckbox(page, "Person 02").click();
  await bulkActions(page).getByRole("button", { name: "Add to group" }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  const dialog = page.getByRole("dialog", { name: "New group" });
  await dialog.getByRole("textbox", { name: "Group name" }).fill("Committee");
  await dialog.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByText("2 contacts added to Committee")).toBeVisible();
  expect(await memberNames(spaceId, "Committee")).toEqual([
    "Person 01",
    "Person 02",
  ]);

  await openGroupFilter(page);
  await page.getByRole("menuitemcheckbox", { name: "Committee" }).click();
  await expect(activeFilters(page)).toContainText("Committee");
  await closeMenus(page);
  await expect(contactCheckbox(page, "Person 03")).toBeHidden();
  await contactCheckbox(page, "Person 02").click();
  await bulkActions(page)
    .getByRole("button", { name: "Remove from group" })
    .click();
  await expect(
    page.getByText("1 contact removed from Committee"),
  ).toBeVisible();
  await expect(contactCheckbox(page, "Person 02")).toBeHidden();
  expect(await memberNames(spaceId, "Committee")).toEqual(["Person 01"]);
  expect(await memberNames(spaceId, "Board")).toContain("Person 01");
  expect(await prisma.contact.count({ where: { spaceId } })).toBe(54);
});

test("filters by several groups, and deletes only who is in them", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("filter", people(5));
  await createGroup(spaceId, "Board", ["Person 01", "Person 02"]);
  await createGroup(spaceId, "Committee", ["Person 02", "Person 03"]);
  await loginWithEmail(page, { email });
  await page.goto("/contacts");

  await openGroupFilter(page);
  await page.getByRole("menuitemcheckbox", { name: "Board" }).click();
  // The menu stays open, to pick more than one.
  await page.getByRole("menuitemcheckbox", { name: "Committee" }).click();
  await closeMenus(page);
  await expect(activeFilters(page).getByRole("listitem")).toHaveCount(2);
  await expect(contactCheckbox(page, "Person 03")).toBeVisible();
  await expect(contactCheckbox(page, "Person 04")).toBeHidden();

  await contactCheckbox(page, "Person 01").click();
  await bulkActions(page).getByRole("button", { name: "Select all 3" }).click();
  // Which of the two would be a guess.
  await expect(
    bulkActions(page).getByRole("button", { name: "Remove from group" }),
  ).toBeHidden();

  await page.getByRole("button", { name: "Remove Board filter" }).click();
  await expect(contactCheckbox(page, "Person 01")).toBeHidden();
  await expect(bulkActions(page)).toBeHidden();
  await openGroupFilter(page);
  await page.getByRole("menuitemcheckbox", { name: "Board" }).click();
  await closeMenus(page);

  await contactCheckbox(page, "Person 01").click();
  await bulkActions(page).getByRole("button", { name: "Select all 3" }).click();
  await bulkActions(page).getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("3 contacts deleted")).toBeVisible();
  const left = await prisma.contact.findMany({
    where: { spaceId },
    orderBy: { name: "asc" },
  });
  expect(left.map(({ name }) => name)).toEqual(["Person 04", "Person 05"]);
});

test("deleting everyone in a group leaves other contacts alone", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("delete", people(5));
  const group = await createGroup(spaceId, "Board", people(3));
  await loginWithEmail(page, { email });
  await page.goto(`/contacts?group=${group.id}`);

  await contactCheckbox(page, "Person 01").click();
  await bulkActions(page).getByRole("button", { name: "Select all 3" }).click();
  await bulkActions(page).getByRole("button", { name: "Delete" }).click();

  // One leaves the group as another joins, so the count alone looks right.
  await prisma.contactGroupMember.deleteMany({
    where: { groupId: group.id, contact: { name: "Person 03" } },
  });
  const joining = await prisma.contact.findFirstOrThrow({
    where: { spaceId, name: "Person 04" },
  });
  await prisma.contactGroupMember.create({
    data: { groupId: group.id, contactId: joining.id },
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete" })
    .click();

  await expect(page.getByText("2 contacts deleted")).toBeVisible();
  const left = await prisma.contact.findMany({
    where: { spaceId },
    orderBy: { name: "asc" },
  });
  expect(left.map(({ name }) => name)).toEqual([
    "Person 03",
    "Person 04",
    "Person 05",
  ]);
});

test("ticks and unticks groups from a contact's menu", async ({ page }) => {
  const { email, spaceId } = await createContactsSpace("menu", people(2));
  await createGroup(spaceId, "Board", ["Person 01"]);
  await createGroup(spaceId, "Committee", []);
  await loginWithEmail(page, { email });
  await page.goto("/contacts");

  const row = page.getByRole("listitem").filter({ hasText: "Person 01" });
  await row.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Groups" }).click();
  const board = page.getByRole("menuitemcheckbox", { name: "Board" });
  const committee = page.getByRole("menuitemcheckbox", { name: "Committee" });
  await expect(board).toBeChecked();
  await committee.click();
  await expect(committee).toBeChecked();
  await expect
    .poll(() => memberNames(spaceId, "Committee"))
    .toEqual(["Person 01"]);
  await board.click();
  await expect(board).not.toBeChecked();
  await expect.poll(() => memberNames(spaceId, "Board")).toEqual([]);
  await closeMenus(page);
  await expect(row).toContainText("Committee");
});

test("adding or importing in a group includes existing contacts", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("existing", people(3));
  const group = await createGroup(spaceId, "Board", []);
  await loginWithEmail(page, { email });
  await page.goto(`/contacts?group=${group.id}`);

  await page.getByRole("button", { name: "Add contact" }).first().click();
  const addDialog = page.getByRole("dialog", { name: "Add contact" });
  await addDialog.getByRole("textbox", { name: "Name" }).fill("Another Name");
  await addDialog
    .getByRole("textbox", { name: "Email" })
    .fill(emailFor("Person 01"));
  await addDialog.getByRole("button", { name: "Add contact" }).click();
  await expect(contactCheckbox(page, "Person 01")).toBeVisible();

  await page.getByRole("button", { name: "Import" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import contacts" });
  await dialog.getByTestId("import-contacts-input").setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `name,email\nOther Name,${emailFor("Person 02")}\nSam Lee,sam@example.com`,
    ),
  });
  await dialog.getByRole("button", { name: "Import 2 contacts" }).click();
  await expect(page.getByText("2 contacts added to Board")).toBeVisible();
  expect(await memberNames(spaceId, "Board")).toEqual([
    "Person 01",
    "Person 02",
    "Sam Lee",
  ]);
});

test("a group takes up to 100 contacts, all or none", async ({ page }) => {
  const { email, spaceId, userId } = await createContactsSpace(
    "limit",
    people(104),
  );
  const group = await createGroup(spaceId, "Board", people(98));
  await loginWithEmail(page, { email });
  const full = page.getByText("A group can have up to 100 contacts");

  // Person 01 is in it already, but the other three don't fit.
  await page.goto("/contacts");
  for (const name of ["Person 01", "Person 100", "Person 101", "Person 102"]) {
    await contactCheckbox(page, name).click();
  }
  await bulkActions(page).getByRole("button", { name: "Add to group" }).click();
  await page.getByRole("menuitem", { name: "Board" }).click();
  await expect(full).toBeVisible();
  expect(await memberNames(spaceId, "Board")).toHaveLength(98);

  // Nor can a new group start with too many.
  await page.goto("/contacts");
  await contactCheckbox(page, "Person 01").click();
  await bulkActions(page)
    .getByRole("button", { name: "Select all 104" })
    .click();
  await bulkActions(page).getByRole("button", { name: "Add to group" }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  const newGroup = page.getByRole("dialog", { name: "New group" });
  await newGroup.getByRole("textbox", { name: "Group name" }).fill("Everyone");
  await newGroup.getByRole("button", { name: "Create group" }).click();
  await expect(full).toBeVisible();
  expect(await prisma.contactGroup.count({ where: { spaceId } })).toBe(1);

  // An import that doesn't fit saves no contacts either.
  await page.goto(`/contacts?group=${group.id}`);
  await page.getByRole("button", { name: "Import" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import contacts" });
  const chooseFile = (count: number) =>
    dialog.getByTestId("import-contacts-input").setInputFiles({
      name: "contacts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "name,email",
          ...Array.from(
            { length: count },
            (_, i) => `New ${i},new-${i}@example.com`,
          ),
        ].join("\n"),
      ),
    });
  await chooseFile(101);
  await expect(
    dialog.getByText("A group can have up to 100 contacts"),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Import 101 contacts" }),
  ).toBeDisabled();
  await chooseFile(3);
  await dialog.getByRole("button", { name: "Import 3 contacts" }).click();
  await expect(dialog.getByText("Nothing was imported.")).toBeVisible();
  expect(await prisma.contact.count({ where: { spaceId } })).toBe(104);

  // Contacts added at the same time can't take it past the limit together.
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      Effect.runPromise(
        createContact({
          spaceId: spaceId as AuthorizedSpaceId,
          userId,
          email: `late-${i}@example.com`,
          name: `Late ${i}`,
          source: "manual",
          groupId: group.id,
        }).pipe(
          Effect.as(true),
          Effect.catchTag("ContactGroupFullError", () => Effect.succeed(false)),
          Effect.provide(Database.layer(() => prisma)),
        ),
      ),
    ),
  );
  expect(results.filter(Boolean)).toHaveLength(2);
  expect(await memberNames(spaceId, "Board")).toHaveLength(100);
  expect(await prisma.contact.count({ where: { spaceId } })).toBe(106);

  await page.goto(`/contacts?group=${group.id}`);
  await page.getByRole("button", { name: "Add contact" }).first().click();
  const addDialog = page.getByRole("dialog", { name: "Add contact" });
  await addDialog.getByRole("textbox", { name: "Name" }).fill("One More");
  await addDialog
    .getByRole("textbox", { name: "Email" })
    .fill("one-more@example.com");
  await addDialog.getByRole("button", { name: "Add contact" }).click();
  await expect(full).toBeVisible();
  expect(await memberNames(spaceId, "Board")).toHaveLength(100);
});

test("a group from another space is never shown or changed", async ({
  page,
}) => {
  const other = await createContactsSpace("other", ["Private Person"]);
  const group = await createGroup(other.spaceId, "Secret", ["Private Person"]);
  const { email } = await createContactsSpace("outsider", people(1));
  await loginWithEmail(page, { email });
  await page.goto(`/contacts?group=${group.id}`);

  await expect(contactCheckbox(page, "Person 01")).toBeVisible();
  await expect(page.getByText("Private Person")).toBeHidden();
  await expect(activeFilters(page)).toBeHidden();
  expect(new URL(page.url()).searchParams.has("group")).toBe(false);
});

test("removing a group filter while a search is pending keeps it removed", async ({
  page,
}) => {
  const { email, spaceId } = await createContactsSpace("pending", people(3));
  const group = await createGroup(spaceId, "Board", ["Person 01"]);
  await loginWithEmail(page, { email });
  await page.goto(`/contacts?group=${group.id}`);

  await expect(contactCheckbox(page, "Person 01")).toBeVisible();

  const search = page.getByPlaceholder("Search contacts by name or email...");
  // Next removes its hidden copy of streamed content on a timer, which would
  // never run once the clock is paused.
  await expect(search).toHaveCount(1);

  // Holds the search's debounce until the filter is gone.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  await search.fill("person");
  await page.getByRole("button", { name: "Remove Board filter" }).click();
  await page.waitForURL((url) => !url.searchParams.has("group"));
  await expect(contactCheckbox(page, "Person 03")).toBeVisible();
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
  await page.clock.resume();

  await page.waitForURL((url) => url.searchParams.get("q") === "person");
  expect(new URL(page.url()).searchParams.has("group")).toBe(false);
  await expect(contactCheckbox(page, "Person 03")).toBeVisible();
});

test("renames and deletes nothing when another tab switched space", async ({
  page,
}) => {
  const { email, spaceId, userId } = await createContactsSpace(
    "tabs",
    people(1),
  );
  await createGroup(spaceId, "Board", []);
  await loginWithEmail(page, { email });

  const second = await prisma.space.create({
    data: { name: "Second", ownerId: userId },
  });
  await prisma.spaceMember.create({
    data: {
      userId,
      spaceId: second.id,
      role: "ADMIN",
      lastSelectedAt: new Date(0),
    },
  });
  const selectSpace = (id: string, at: number) =>
    prisma.spaceMember.updateMany({
      where: { userId, spaceId: id },
      data: { lastSelectedAt: new Date(at) },
    });
  const message = page.getByText(
    "You switched to another space. Nothing was changed.",
  );

  for (const [index, action] of (["Rename", "Delete"] as const).entries()) {
    const now = Date.now() + index * 10_000;
    await selectSpace(spaceId, now);
    await page.goto("/contacts/groups");
    await groupRow(page, "Board")
      .getByRole("button", { name: "More options" })
      .click();
    await page.getByRole("menuitem", { name: `${action} group` }).click();

    // What switching space in another tab does.
    await selectSpace(second.id, now + 5000);
    const dialog = page.getByRole(
      action === "Rename" ? "dialog" : "alertdialog",
      { name: `${action} group` },
    );
    if (action === "Rename") {
      await dialog.getByRole("textbox").fill("Committee");
      await dialog.getByRole("button", { name: "Save" }).click();
    } else {
      await dialog.getByRole("button", { name: "Delete" }).click();
    }

    await expect(message).toBeVisible();
    await expect(page.getByText("Group deleted")).toBeHidden();
  }
  const groups = await prisma.contactGroup.findMany({ where: { spaceId } });
  expect(groups.map(({ name }) => name)).toEqual(["Board"]);
});
