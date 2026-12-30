import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import { getApiContactScope, getContact } from "@/features/contact/data";
import { CONTACT_GROUP_MAX_CONTACTS } from "@/features/contact/group/constants";
import {
  getContactGroup,
  listContactGroupsAfter,
} from "@/features/contact/group/data";
import {
  addContactsToGroupById,
  createContactGroup,
  deleteContactGroup,
  removeContactFromGroup,
  renameContactGroup,
} from "@/features/contact/group/mutations";
import type { ContactMember } from "@/features/contact/types";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

// The public API cannot be reached here (its rate limiter fails closed
// without a KV store), so what its contact group endpoints call is exercised
// directly against the database.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createUser(name: string) {
  const user = await createUserInDb({
    email: `contact-groups-api-${name}-${runId}@example.com`,
    name,
  });
  createdUserIds.push(user.id);
  return user;
}

async function createSpace(name: string) {
  const user = await createUser(name);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  const spaceId = space.id as AuthorizedSpaceId;
  return {
    member: { spaceId, userId: user.id },
    scope: await getApiContactScope({ spaceId }),
  };
}

function run<A, E>(effect: EffectType.Effect<A, E, Database>) {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma))),
  );
}

async function addContacts(member: ContactMember, count: number) {
  const contacts = await prisma.contact.createManyAndReturn({
    data: Array.from({ length: count }, (_, i) => ({
      spaceId: member.spaceId,
      createdById: member.userId,
      email: `contact-${i}@example.com`,
      name: `Contact ${i}`,
      source: "api",
    })),
    select: { id: true },
  });
  return contacts.map(({ id }) => id);
}

const addGroup = (member: ContactMember, name: string) =>
  run(createContactGroup({ ...member, name })).then(({ group }) => group.id);

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("reads every group once when the cursor's group is deleted", async () => {
  const { member, scope } = await createSpace("pages");
  const names = ["A", "B", "C", "D", "E"];
  for (const name of names) {
    await addGroup(member, name);
  }

  const first = await listContactGroupsAfter({ scope, limit: 2 });
  const cursor = first.nextCursor;
  if (!cursor) throw new Error("Expected a next page");
  await run(deleteContactGroup({ ...member, id: cursor }));

  const second = await listContactGroupsAfter({ scope, cursor, limit: 2 });
  const third = await listContactGroupsAfter({
    scope,
    cursor: second.nextCursor ?? undefined,
    limit: 2,
  });

  expect(third.nextCursor).toBeNull();
  expect(
    [...first.groups, ...second.groups, ...third.groups]
      .map(({ name }) => name)
      .sort(),
  ).toEqual(names);
});

test("adds and removes contacts, who stay contacts", async () => {
  const { member, scope } = await createSpace("members");
  const [ada, ben] = await addContacts(member, 2);
  const groupId = await addGroup(member, "Committee");

  await run(addContactsToGroupById({ ...member, groupId, contactIds: [ada] }));
  // Repeats, in the request or of who is in the group, are not errors.
  await run(
    addContactsToGroupById({ ...member, groupId, contactIds: [ada, ben, ben] }),
  );
  expect(await getContactGroup({ scope, id: groupId })).toMatchObject({
    contactCount: 2,
  });

  await run(removeContactFromGroup({ ...member, groupId, contactId: ada }));
  expect(await getContactGroup({ scope, id: groupId })).toMatchObject({
    contactCount: 1,
  });
  expect(await getContact({ scope, id: ada })).toMatchObject({ groups: [] });
  await expect(
    run(removeContactFromGroup({ ...member, groupId, contactId: ada })),
  ).rejects.toMatchObject({ _tag: "ContactNotInGroupError" });

  await run(deleteContactGroup({ ...member, id: groupId }));
  expect(await getContact({ scope, id: ben })).not.toBeNull();
});

test("an unknown contact keeps the others out too", async () => {
  const { member, scope } = await createSpace("unknown");
  const theirs = await createSpace("unknown-theirs");
  const [mine] = await addContacts(member, 1);
  const [foreign] = await addContacts(theirs.member, 1);
  const groupId = await addGroup(member, "Committee");

  for (const unknown of [foreign, "nope"]) {
    await expect(
      run(
        addContactsToGroupById({
          ...member,
          groupId,
          contactIds: [mine, unknown],
        }),
      ),
    ).rejects.toMatchObject({ _tag: "UnknownContactError" });
  }
  expect(await getContactGroup({ scope, id: groupId })).toMatchObject({
    contactCount: 0,
  });
});

test("an add past the limit adds no one", async () => {
  const { member, scope } = await createSpace("limit");
  const ids = await addContacts(member, CONTACT_GROUP_MAX_CONTACTS + 1);
  const groupId = await addGroup(member, "Committee");
  await run(
    addContactsToGroupById({
      ...member,
      groupId,
      contactIds: ids.slice(0, CONTACT_GROUP_MAX_CONTACTS - 1),
    }),
  );

  await expect(
    run(
      addContactsToGroupById({
        ...member,
        groupId,
        contactIds: ids.slice(CONTACT_GROUP_MAX_CONTACTS - 1),
      }),
    ),
  ).rejects.toMatchObject({ _tag: "ContactGroupFullError" });
  expect(await getContactGroup({ scope, id: groupId })).toMatchObject({
    contactCount: CONTACT_GROUP_MAX_CONTACTS - 1,
  });
});

/** Every read and write of a group must act as if it did not exist. */
async function expectOutOfReach({
  member,
  scope,
  groupId,
  contactInGroup,
  ownContact,
}: Awaited<ReturnType<typeof createSpace>> & {
  groupId: string;
  contactInGroup: string;
  ownContact: string;
}) {
  expect(await getContactGroup({ scope, id: groupId })).toBeNull();
  expect((await listContactGroupsAfter({ scope, limit: 20 })).groups).toEqual(
    [],
  );
  for (const write of [
    renameContactGroup({ ...member, id: groupId, name: "Changed" }),
    addContactsToGroupById({ ...member, groupId, contactIds: [ownContact] }),
    removeContactFromGroup({ ...member, groupId, contactId: contactInGroup }),
    deleteContactGroup({ ...member, id: groupId }),
  ]) {
    await expect(
      run(write as EffectType.Effect<unknown, unknown, Database>),
    ).rejects.toMatchObject({ _tag: "ContactGroupNotFoundError" });
  }
}

test("a space cannot reach another space's groups", async () => {
  const theirs = await createSpace("theirs");
  const mine = await createSpace("mine");
  const [contactInGroup] = await addContacts(theirs.member, 1);
  const [ownContact] = await addContacts(mine.member, 1);
  const groupId = await addGroup(theirs.member, "Committee");
  await run(
    addContactsToGroupById({
      ...theirs.member,
      groupId,
      contactIds: [contactInGroup],
    }),
  );

  await expectOutOfReach({ ...mine, groupId, contactInGroup, ownContact });

  expect(
    await getContactGroup({ scope: theirs.scope, id: groupId }),
  ).toMatchObject({ name: "Committee", contactCount: 1 });
  // The name is only taken in the other space.
  await addGroup(mine.member, "committee");
  await expect(addGroup(mine.member, "Committee")).rejects.toMatchObject({
    _tag: "ContactGroupNameTakenError",
  });
});

test("without collaboration, the API cannot reach another member's groups", async () => {
  const { member } = await createSpace("owner");
  const ann = await createUser("ann");
  await prisma.space.update({
    where: { id: member.spaceId },
    data: {
      shared: false,
      members: { create: { userId: ann.id, role: "MEMBER" } },
    },
  });
  const annMember = { ...member, userId: ann.id };
  const [contactInGroup] = await addContacts(annMember, 1);
  const [ownContact] = await addContacts(member, 1);
  const groupId = await addGroup(annMember, "Committee");
  const scope = await getApiContactScope({ spaceId: member.spaceId });

  await expectOutOfReach({
    member,
    scope,
    groupId,
    contactInGroup,
    ownContact,
  });

  const ownGroup = await addGroup(member, "Committee");
  await expect(
    run(
      addContactsToGroupById({
        ...member,
        groupId: ownGroup,
        contactIds: [contactInGroup],
      }),
    ),
  ).rejects.toMatchObject({ _tag: "UnknownContactError" });
});
