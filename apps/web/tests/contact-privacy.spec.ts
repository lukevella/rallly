import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import {
  findContactScope,
  getApiContactScope,
  getContact,
  hasContacts,
  listContacts,
  listContactsAfter,
  listContactsByEmail,
  searchContacts,
} from "@/features/contact/data";
import {
  getContactGroupMembers,
  listContactGroupIdsByEmail,
  listContactGroups,
  searchContactGroups,
} from "@/features/contact/group/data";
import {
  addContactsToGroup,
  createContactGroup,
  deleteContactGroup,
  removeContactsFromGroup,
  renameContactGroup,
} from "@/features/contact/group/mutations";
import {
  createContact,
  deleteContact,
  deleteContacts,
  importContacts,
  updateContact,
} from "@/features/contact/mutations";
import type { ContactMember } from "@/features/contact/types";
import {
  deleteMemberContacts,
  reassignMemberContacts,
} from "@/features/contact-ownership/mutations";
import { createEventType } from "@/features/event-types/mutations";
import { listInviteSuggestions } from "@/features/poll/invite/data";
import { createPoll } from "@/features/poll/mutations";
import { leaveSpace, updateSpaceShared } from "@/features/space/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { deleteUserRecord } from "@/features/user/mutations";
import { Database, transaction } from "@/lib/effect/db";
import { createUserInDb, loginWithEmail } from "./test-utils";

// Whose contacts are whose in a space with several members, against the
// database: the reads and writes the app and the API go through, and what
// changes when collaboration or the members do.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];
let spaceCount = 0;

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

function run<A, E>(effect: EffectType.Effect<A, E, Database>) {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma))),
  );
}

/** A space with an owner and two members, Ann and Ben. */
async function createSpace({ shared = false } = {}) {
  spaceCount += 1;
  const createUser = async (name: string) => {
    const user = await createUserInDb({
      email: `privacy-${name}-${spaceCount}-${runId}@example.com`,
      name,
    });
    createdUserIds.push(user.id);
    return user;
  };
  const owner = await createUser("owner");
  const ann = await createUser("ann");
  const ben = await createUser("ben");
  const { id } = await prisma.space.create({
    data: {
      name: "Privacy",
      ownerId: owner.id,
      tier: "pro",
      shared,
      members: {
        create: [
          { userId: owner.id, role: "ADMIN" as const },
          { userId: ann.id },
          { userId: ben.id },
        ].map((member) => ({
          ...member,
          lastSelectedAt: new Date(Date.now() + 60_000),
        })),
      },
    },
  });
  const spaceId = id as AuthorizedSpaceId;
  const member = (user: { id: string; email: string }) => ({
    spaceId,
    userId: user.id,
    email: user.email,
  });
  return {
    spaceId,
    owner: member(owner),
    ann: member(ann),
    ben: member(ben),
  };
}

const ids = ({ spaceId, userId }: ContactMember) => ({ spaceId, userId });

async function add(
  member: ContactMember,
  email: string,
  { name = email, groupId }: { name?: string; groupId?: string } = {},
) {
  const { contactId } = await run(
    createContact({ ...ids(member), email, name, source: "manual", groupId }),
  );
  return contactId;
}

const leave = ({ spaceId, userId }: ContactMember) =>
  run(leaveSpace({ userId, spaceId, timeZone: "UTC" }));

const poll = (member: ContactMember) =>
  createPoll({
    ...ids(member),
    title: "Late",
    options: [{ startTime: new Date("2030-01-01T00:00:00Z"), duration: 0 }],
  });

const eventType = ({ spaceId, userId }: ContactMember) =>
  createEventType({
    spaceId,
    hostId: userId,
    input: { name: "Late", duration: 30, capacity: 1 },
  });

/** What deleting an account does to the database. */
const deleteAccount = ({ userId }: ContactMember) =>
  run(transaction(deleteUserRecord({ userId })));

/** How many contacts and groups the space has. */
const createdIn = (spaceId: string) =>
  Promise.all([
    prisma.contact.count({ where: { spaceId } }),
    prisma.contactGroup.count({ where: { spaceId } }),
  ]);

async function addGroup(
  member: ContactMember,
  name: string,
  contactIds: string[] = [],
) {
  const { group } = await run(
    createContactGroup({
      ...ids(member),
      name,
      selection: { mode: "some", ids: contactIds },
    }),
  );
  return group.id;
}

async function scopeOf(member: ContactMember) {
  const scope = await findContactScope(ids(member));
  if (!scope) throw new Error("Expected a scope");
  return scope;
}

/** What a member's contacts pages show: people, and groups with who is in. */
async function view(member: ContactMember) {
  const scope = await scopeOf(member);
  const [{ contacts }, groups] = await Promise.all([
    listContacts({ scope, page: 1, pageSize: 50 }),
    listContactGroups({ scope }),
  ]);
  return {
    people: contacts.map(({ email }) => email).sort(),
    groups: Object.fromEntries(
      await Promise.all(
        groups.map(async ({ id, name }) => [
          name,
          (await getContactGroupMembers({ scope, groupId: id }))
            ?.map(({ email }) => email)
            .sort(),
        ]),
      ),
    ),
  };
}

const share = (spaceId: string, shared: boolean) =>
  run(updateSpaceShared({ spaceId, shared, contactsConfirmed: true }));

test.describe("collaboration off", () => {
  test("a member can't read another's contacts or groups", async () => {
    const { owner, ann, ben, spaceId } = await createSpace();
    const id = await add(ann, "zoe@example.com");
    const groupId = await addGroup(ann, "Choir", [id]);

    for (const member of [owner, ben]) {
      const scope = await scopeOf(member);
      expect(await view(member)).toEqual({ people: [], groups: {} });
      expect(await getContact({ scope, id })).toBeNull();
      expect(await hasContacts({ scope })).toBe(false);
      expect(await searchContacts({ scope, query: "zoe", limit: 9 })).toEqual(
        [],
      );
      expect(
        await listContactsByEmail({ scope, emails: ["zoe@example.com"] }),
      ).toEqual([]);
      expect(await searchContactGroups({ scope, query: "choir" })).toEqual([]);
      expect(await getContactGroupMembers({ scope, groupId })).toBeNull();
      expect(
        (
          await listContactGroupIdsByEmail({
            scope,
            emails: ["zoe@example.com"],
          })
        ).size,
      ).toBe(0);
      expect(
        (await listContactsAfter({ scope, groupId, limit: 9 })).contacts,
      ).toEqual([]);
    }
    expect(await view(ann)).toEqual({
      people: ["zoe@example.com"],
      groups: { Choir: ["zoe@example.com"] },
    });

    // The invite picker, on a poll of each member's own.
    const suggestionsFor = async (member: typeof ann) => {
      const poll = await prisma.poll.create({
        data: {
          id: `privacy-${member.userId}`,
          title: "Privacy",
          userId: member.userId,
          spaceId,
        },
      });
      return listInviteSuggestions({
        pollId: poll.id,
        user: { id: member.userId, email: member.email },
        query: "o",
      });
    };
    expect(await suggestionsFor(ben)).toEqual({
      people: [],
      groups: [],
      hasContacts: false,
    });
    expect(await suggestionsFor(ann)).toMatchObject({
      people: [{ email: "zoe@example.com" }],
      groups: [{ name: "Choir" }],
      hasContacts: true,
    });
  });

  test("a member can't change another's contacts or groups", async () => {
    const { owner, ann, ben } = await createSpace();
    const id = await add(ann, "zoe@example.com");
    const groupId = await addGroup(ann, "Choir", [id]);
    const everything = {
      mode: "all" as const,
      asOf: new Date(Date.now() + 60_000),
      shared: false,
      excludedIds: [],
    };

    for (const member of [owner, ben].map(ids)) {
      const mine = await add(member, `mine-${member.userId}@example.com`);
      const myGroup = await addGroup(member, "Mine");
      const some = { mode: "some" as const, ids: [id] };

      await expect(
        run(updateContact({ ...member, id, name: "Changed" })),
      ).rejects.toMatchObject({ _tag: "ContactNotFoundError" });
      await expect(run(deleteContact({ ...member, id }))).rejects.toMatchObject(
        { _tag: "ContactNotFoundError" },
      );
      expect(await run(deleteContacts({ ...member, selection: some }))).toEqual(
        { count: 0 },
      );
      await expect(
        run(renameContactGroup({ ...member, id: groupId, name: "Changed" })),
      ).rejects.toMatchObject({ _tag: "ContactGroupNotFoundError" });
      await expect(
        run(deleteContactGroup({ ...member, id: groupId })),
      ).rejects.toMatchObject({ _tag: "ContactGroupNotFoundError" });
      await expect(
        run(
          addContactsToGroup({
            ...member,
            groupId,
            selection: { mode: "some", ids: [mine] },
          }),
        ),
      ).rejects.toMatchObject({ _tag: "ContactGroupNotFoundError" });
      await expect(
        add(member, "new@example.com", { groupId }),
      ).rejects.toMatchObject({ _tag: "ContactGroupNotFoundError" });
      expect(
        await run(
          addContactsToGroup({ ...member, groupId: myGroup, selection: some }),
        ),
      ).toEqual({ count: 0 });
      expect(
        await run(
          removeContactsFromGroup({ ...member, groupId, selection: some }),
        ),
      ).toEqual({ count: 0 });
      // "All" is all of theirs.
      expect(
        await run(
          deleteContacts({
            ...member,
            selection: { ...everything, confirmedCount: 1 },
          }),
        ),
      ).toEqual({ count: 1 });
    }

    expect(await view(ann)).toEqual({
      people: ["zoe@example.com"],
      groups: { Choir: ["zoe@example.com"] },
    });
  });

  test("a member can't see another's rows through a group they share", async () => {
    const { ann, ben } = await createSpace();
    const annsId = await add(ann, "zoe@example.com");
    const bensId = await add(ben, "yan@example.com");
    const groupId = await addGroup(ann, "Choir", [annsId]);
    // No write makes this link; only older data could hold it.
    await prisma.contactGroupMember.create({
      data: { contactId: bensId, groupId },
    });

    expect(await view(ann)).toEqual({
      people: ["zoe@example.com"],
      groups: { Choir: ["zoe@example.com"] },
    });
    expect(
      await listContactGroups({ scope: await scopeOf(ann) }),
    ).toMatchObject([{ contactCount: 1 }]);
    expect(
      await getContact({ scope: await scopeOf(ben), id: bensId }),
    ).toMatchObject({ groups: [] });
  });

  test("a member can't tell that another has an address or a name", async () => {
    const { ann, ben } = await createSpace();
    const annsId = await add(ann, "zoe@example.com", { name: "Ann's Zoe" });
    await addGroup(ann, "Choir", [annsId]);

    // The same outcomes as in a space with nobody else.
    const id = await add(ben, "ZOE@example.com", { name: "Ben's Zoe" });
    await addGroup(ben, "choir", [id]);
    const other = await add(ben, "yan@example.com");
    await run(deleteContact({ ...ids(ben), id }));
    await run(
      updateContact({ ...ids(ben), id: other, email: "zoe@example.com" }),
    );
    await run(deleteContact({ ...ids(ben), id: other }));
    expect(
      await run(
        importContacts({
          ...ids(ben),
          contacts: [{ email: "zoe@example.com", name: "Zoe" }],
        }),
      ),
    ).toMatchObject({ created: 1, skipped: 0 });

    // Their own still count.
    await expect(add(ben, "zoe@example.com")).rejects.toMatchObject({
      _tag: "ContactEmailTakenError",
    });
    await expect(addGroup(ben, "Choir")).rejects.toMatchObject({
      _tag: "ContactGroupNameTakenError",
    });
    expect(
      await getContact({ scope: await scopeOf(ann), id: annsId }),
    ).toMatchObject({ name: "Ann's Zoe" });
  });

  test("the owner keeps their contacts, in the app and the API, and has those without a creator", async ({
    page,
  }) => {
    const { spaceId, owner, ann } = await createSpace();
    await add(owner, "owned@example.com", { name: "Owned Contact" });
    await add(ann, "private@example.com", { name: "Private Contact" });
    await prisma.contact.create({
      data: {
        spaceId,
        email: "unowned@example.com",
        name: "Orphan Contact",
        source: "manual",
      },
    });
    const owners = ["owned@example.com", "unowned@example.com"];

    expect((await view(owner)).people).toEqual(owners);
    expect((await view(ann)).people).toEqual(["private@example.com"]);
    await expect(add(owner, "unowned@example.com")).rejects.toMatchObject({
      _tag: "ContactEmailTakenError",
    });
    const { contacts } = await listContactsAfter({
      scope: await getApiContactScope({ spaceId }),
      limit: 9,
    });
    expect(contacts.map(({ email }) => email).sort()).toEqual(owners);

    await loginWithEmail(page, { email: owner.email });
    await page.goto("/");
    await page.getByRole("link", { name: "Contacts" }).first().click();
    const main = page.locator("#main-content");
    await expect(main.getByText("Owned Contact")).toBeVisible();
    await expect(main.getByText("Orphan Contact")).toBeVisible();
    await expect(main.getByText("Private Contact")).toHaveCount(0);
  });
});

test.describe("turning collaboration on", () => {
  test("merges contacts and numbers groups with the same name", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    const annsZoe = await add(ann, "zoe@example.com", { name: "Ann's Zoe" });
    const bensZoe = await add(ben, "Zoe@example.com", { name: "Ben's Zoe" });
    const bensYan = await add(ben, "yan@example.com");
    await addGroup(ann, "Choir", [annsZoe]);
    await addGroup(ben, "choir", [bensZoe, bensYan]);
    await addGroup(ben, "Choir (2)", [bensZoe]);

    await share(spaceId, true);

    const all = {
      people: ["yan@example.com", "zoe@example.com"],
      groups: {
        Choir: ["zoe@example.com"],
        "choir (3)": ["yan@example.com", "zoe@example.com"],
        "Choir (2)": ["zoe@example.com"],
      },
    };
    for (const member of [owner, ann, ben]) {
      expect(await view(member)).toEqual(all);
    }
    expect(
      await getContact({ scope: await scopeOf(ben), id: annsZoe }),
    ).toMatchObject({ name: "Ann's Zoe" });

    // One address book: an address is taken whoever saved it.
    await expect(add(owner, "zoe@example.com")).rejects.toMatchObject({
      _tag: "ContactEmailTakenError",
    });
    await expect(addGroup(owner, "CHOIR")).rejects.toMatchObject({
      _tag: "ContactGroupNameTakenError",
    });
  });

  test("keeps full groups with the same name whole", async () => {
    const { spaceId, ann, ben } = await createSpace();
    for (const member of [ann, ben]) {
      const groupId = await addGroup(member, "Everyone");
      await run(
        importContacts({
          ...ids(member),
          groupId,
          contacts: Array.from({ length: 100 }, (_, i) => ({
            email: `${member === ann ? "ann" : "ben"}-${i}@example.com`,
            name: `Person ${i}`,
          })),
        }),
      );
    }

    await share(spaceId, true);

    const groups = await listContactGroups({ scope: await scopeOf(ann) });
    expect(groups).toMatchObject([
      { name: "Everyone", contactCount: 100 },
      { name: "Everyone (2)", contactCount: 100 },
    ]);
  });

  test("two members adding an address at the same time make one contact", async () => {
    const { ann, ben, spaceId } = await createSpace({ shared: true });
    const results = await Promise.allSettled(
      [ann, ben, ann, ben].map((member) => add(member, "zoe@example.com")),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(await prisma.contact.count({ where: { spaceId } })).toBe(1);
  });

  test("a contact added while it is turned on is merged or refused", async () => {
    const { ann, ben, spaceId } = await createSpace();
    await add(ann, "zoe@example.com");
    const [sharing] = await Promise.allSettled([
      share(spaceId, true),
      add(ben, "zoe@example.com"),
    ]);
    expect(sharing.status).toBe("fulfilled");
    expect(
      await prisma.space.findUnique({
        where: { id: spaceId },
        select: { shared: true },
      }),
    ).toEqual({ shared: true });
    expect(await prisma.contact.count({ where: { spaceId } })).toBe(1);
  });

  test("everyone selected on a private list is nobody once it is shared", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    await add(ann, "anns@example.com");
    await add(ben, "bens@example.com");
    const groupId = await addGroup(ben, "Choir");
    const selection = {
      mode: "all" as const,
      asOf: new Date(Date.now() + 60_000),
      shared: false,
      excludedIds: [],
    };

    await share(spaceId, true);

    // The owner too, who sees those without a creator.
    for (const member of [owner, ann]) {
      expect(
        await run(addContactsToGroup({ ...ids(member), groupId, selection })),
      ).toEqual({ count: 0 });
      expect(
        await run(
          deleteContacts({
            ...ids(member),
            selection: { ...selection, confirmedCount: 9 },
          }),
        ),
      ).toEqual({ count: 0 });
    }

    // Read again, the list is everyone's.
    expect(
      await run(
        deleteContacts({
          ...ids(ann),
          selection: { ...selection, shared: true, confirmedCount: 2 },
        }),
      ),
    ).toEqual({ count: 2 });
    expect((await view(ann)).people).toEqual([]);
  });
});

test.describe("turning collaboration off", () => {
  test("gives everything to the owner", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    await add(owner, "owned@example.com");
    const annsId = await add(ann, "anns@example.com");
    await addGroup(ann, "Choir", [annsId]);
    await share(spaceId, true);
    const bensId = await add(ben, "bens@example.com");
    await addGroup(ben, "Band", [annsId, bensId]);
    const all = await view(ann);

    await share(spaceId, false);

    expect(await view(owner)).toEqual(all);
    for (const member of [ann, ben]) {
      expect(await view(member)).toEqual({ people: [], groups: {} });
    }
    // The owner's list has them, so they are taken for the owner alone.
    await expect(add(owner, "bens@example.com")).rejects.toMatchObject({
      _tag: "ContactEmailTakenError",
    });
    await add(ben, "bens@example.com", { name: "Ben's own" });

    // On again, the older one stays.
    await share(spaceId, true);
    expect(await view(ben)).toEqual(all);
    expect(
      await getContact({ scope: await scopeOf(ben), id: bensId }),
    ).toMatchObject({ name: "bens@example.com" });
  });
});

test.describe("the collaboration setting", () => {
  async function openSetting(
    page: Page,
    member: ContactMember & { email: string },
  ) {
    await loginWithEmail(page, { email: member.email });
    await page.goto("/settings/general");
    const toggle = page.getByRole("switch", { name: "Team collaboration" });
    return {
      toggle,
      dialog: page.getByRole("alertdialog"),
      change: async () => {
        await toggle.click();
        await page
          .getByRole("button", { name: "Save", exact: true })
          .last()
          .click();
      },
    };
  }

  const expectShared = (spaceId: string, shared: boolean) =>
    expect
      .poll(() =>
        prisma.space.findUnique({
          where: { id: spaceId },
          select: { shared: true },
        }),
      )
      .toEqual({ shared });

  test("asks before it shares members' contacts, and only then", async ({
    page,
  }) => {
    const { spaceId, owner, ann } = await createSpace();
    await add(ann, "anns@example.com");
    const { toggle, dialog, change } = await openSetting(page, owner);

    await change();
    await expect(dialog).toContainText("This can't be undone.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectShared(spaceId, false);
    expect((await view(owner)).people).toEqual([]);

    // Still staged, so it can be saved again.
    await page
      .getByRole("button", { name: "Save", exact: true })
      .last()
      .click();
    await dialog.getByRole("button", { name: "Turn on collaboration" }).click();
    await expectShared(spaceId, true);
    expect((await view(owner)).people).toEqual(["anns@example.com"]);

    // Off doesn't ask.
    await expect(toggle).toBeChecked();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await change();
    await expectShared(spaceId, false);
    await expect(dialog).toBeHidden();
    expect((await view(ann)).people).toEqual([]);
  });

  test("doesn't ask when nobody has contacts", async ({ page }) => {
    const { spaceId, owner } = await createSpace();
    const { dialog, change } = await openSetting(page, owner);
    await change();
    await expectShared(spaceId, true);
    await expect(dialog).toBeHidden();
  });

  test("asks for a group without contacts, but not an owner on their own", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    const unconfirmed = () =>
      run(
        updateSpaceShared({ spaceId, shared: true, contactsConfirmed: false }),
      );
    await addGroup(ann, "Choir");
    await expect(unconfirmed()).rejects.toMatchObject({
      _tag: "SharingContactsUnconfirmedError",
    });
    await expectShared(spaceId, false);

    await add(owner, "owned@example.com");
    await leave(ann);
    await leave(ben);
    await unconfirmed();
    await expectShared(spaceId, true);
  });
});

test.describe("a member who goes", () => {
  async function createLeaver() {
    const space = await createSpace();
    const { ann, ben, owner } = space;
    for (const member of [owner, ann]) {
      await add(member, "zoe@example.com", { name: "Kept" });
      await addGroup(member, "Choir");
    }
    const zoe = await add(ben, "zoe@example.com", { name: "Ben's Zoe" });
    const yan = await add(ben, "yan@example.com");
    await addGroup(ben, "Choir", [zoe, yan]);
    return space;
  }

  const combined = {
    people: ["yan@example.com", "zoe@example.com"],
    groups: {
      Choir: [],
      "Choir (2)": ["yan@example.com", "zoe@example.com"],
    },
  };

  test("reassigning keeps the recipient's own contact and both groups", async () => {
    const { spaceId, owner, ann, ben } = await createLeaver();
    await run(
      transaction(
        reassignMemberContacts({
          spaceId,
          fromUserId: ben.userId,
          toUserId: ann.userId,
        }),
      ),
    );

    expect(await view(ann)).toEqual(combined);
    expect(
      await listContactsByEmail({
        scope: await scopeOf(ann),
        emails: ["zoe@example.com"],
      }),
    ).toMatchObject([{ name: "Kept" }]);
    expect((await view(owner)).people).toEqual(["zoe@example.com"]);
    expect(await view(ben)).toEqual({ people: [], groups: {} });
  });

  test("deleting leaves everyone else's alone", async () => {
    const { spaceId, owner, ann, ben } = await createLeaver();
    await run(
      transaction(deleteMemberContacts({ spaceId, userId: ben.userId })),
    );

    expect(await view(ben)).toEqual({ people: [], groups: {} });
    for (const member of [owner, ann]) {
      expect(await view(member)).toEqual({
        people: ["zoe@example.com"],
        groups: { Choir: [] },
      });
    }
  });

  test("contacts in a shared space belong to nobody and stay", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    const yan = await add(ann, "yan@example.com");
    await addGroup(ann, "Choir", [yan]);
    await share(spaceId, true);
    const zoe = await add(ben, "zoe@example.com");
    await addGroup(ben, "Band", [yan, zoe]);
    expect(
      await run(
        importContacts({
          ...ids(ben),
          contacts: [
            { email: "xia@example.com", name: "Xia" },
            { email: "XIA@example.com", name: "Xia again" },
          ],
        }),
      ),
    ).toMatchObject({ created: 1 });
    const all = await view(owner);
    const owned = { spaceId, createdById: { not: null } };
    expect(await prisma.contact.count({ where: owned })).toBe(0);
    expect(await prisma.contactGroup.count({ where: owned })).toBe(0);

    await leave(ben);
    expect(await view(owner)).toEqual(all);
    await deleteAccount(ann);
    expect(await view(owner)).toEqual(all);

    // The owner's space goes with them.
    await deleteAccount(owner);
    expect(await createdIn(spaceId)).toEqual([0, 0]);
  });

  test("leaving a space that isn't shared deletes them", async () => {
    const { spaceId, owner, ann, ben } = await createLeaver();
    await leave(ben);

    for (const member of [owner, ann]) {
      expect(await view(member)).toEqual({
        people: ["zoe@example.com"],
        groups: { Choir: [] },
      });
    }
    expect(await prisma.contact.count({ where: { spaceId } })).toBe(2);
    expect(await prisma.contactGroup.count({ where: { spaceId } })).toBe(2);
  });

  test("deleting the account deletes them", async () => {
    const { spaceId, owner, ann, ben } = await createLeaver();
    await deleteAccount(ben);
    for (const member of [owner, ann]) {
      expect((await view(member)).people).toEqual(["zoe@example.com"]);
    }
    expect(await prisma.contact.count({ where: { spaceId } })).toBe(2);
    expect(await prisma.contactGroup.count({ where: { spaceId } })).toBe(2);
  });

  test("nothing can be created in the space after leaving it", async () => {
    const { spaceId, ann } = await createSpace();
    await leave(ann);

    for (const effect of [
      createContact({
        ...ids(ann),
        email: "late@example.com",
        name: "Late",
        source: "manual",
      }),
      createContactGroup({ ...ids(ann), name: "Late" }),
      poll(ann),
      eventType(ann),
    ]) {
      await expect(run<unknown, unknown>(effect)).rejects.toMatchObject({
        _tag: "NotSpaceMemberError",
      });
    }
    expect(await createdIn(spaceId)).toEqual([0, 0]);
    expect(await prisma.poll.count({ where: { spaceId } })).toBe(0);
    expect(await prisma.eventType.count({ where: { spaceId } })).toBe(0);
  });

  test("nothing created while leaving stays theirs", async () => {
    const { spaceId, ann } = await createSpace();
    const [left] = await Promise.allSettled([
      leave(ann),
      ...Array.from({ length: 4 }, (_, i) => [
        add(ann, `late-${i}@example.com`),
        addGroup(ann, `Late ${i}`),
        run(poll(ann)),
        run(eventType(ann)),
      ]).flat(),
    ]);
    expect(left.status).toBe("fulfilled");
    expect(await createdIn(spaceId)).toEqual([0, 0]);
    expect(
      await prisma.poll.count({ where: { spaceId, userId: { not: null } } }),
    ).toBe(0);
    expect(
      await prisma.eventType.count({
        where: { spaceId, hostId: { not: null } },
      }),
    ).toBe(0);
  });

  test("creating things while the account is deleted doesn't deadlock with it", async () => {
    const { spaceId, owner, ann, ben } = await createSpace();
    // A member in someone else's space, and an owner in their own.
    for (const member of [ann, ben, owner]) {
      const [deleted, ...added] = await Promise.allSettled([
        deleteAccount(member),
        ...Array.from({ length: 3 }, (_, i) => [
          add(member, `late-${i}@example.com`),
          addGroup(member, `Late ${i}`),
          run(poll(member)),
          run(eventType(member)),
        ]).flat(),
      ]);
      expect(deleted.status).toBe("fulfilled");
      for (const result of added) {
        if (result.status === "rejected") {
          expect(String(result.reason?.cause ?? result.reason)).not.toContain(
            "deadlock",
          );
        }
      }
      expect(
        await prisma.contact.count({
          where: { spaceId, createdById: member.userId },
        }),
      ).toBe(0);
      // Those in the space of someone else stay. An owner's go with the space.
      const polls = await prisma.poll.findMany({ where: { title: "Late" } });
      expect(polls.map(({ userId }) => userId)).not.toContain(member.userId);
      if (member === owner) {
        expect(polls.filter((poll) => poll.spaceId === null)).toEqual([]);
        expect(polls.filter((poll) => poll.spaceId === spaceId)).toEqual([]);
      }
    }
  });

  test("leaving twice at the same time succeeds once", async () => {
    const { spaceId, ben } = await createLeaver();
    const results = await Promise.allSettled([1, 2].map(() => leave(ben)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(
      await prisma.spaceMember.count({
        where: { spaceId, userId: ben.userId },
      }),
    ).toBe(0);
  });
});
