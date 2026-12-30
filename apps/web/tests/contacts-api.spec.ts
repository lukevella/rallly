import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import {
  getContact,
  hasContactsAccess,
  listContactsAfter,
} from "@/features/contact/data";
import {
  createContact,
  deleteContact,
  updateContact,
} from "@/features/contact/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

// The public API cannot be reached here (its rate limiter fails closed
// without a KV store), so what its contact endpoints call is exercised
// directly against the database.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createSpace(name: string) {
  const user = await createUserInDb({
    email: `contacts-api-${name}-${runId}@example.com`,
    name,
  });
  createdUserIds.push(user.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  return space.id as AuthorizedSpaceId;
}

function run<A, E>(effect: EffectType.Effect<A, E, Database>) {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma))),
  );
}

function add(spaceId: AuthorizedSpaceId, name: string) {
  return run(
    createContact({
      spaceId,
      email: `${name.toLowerCase()}@example.com`,
      name,
      source: "api",
      createdById: null,
    }),
  ).then(({ contactId }) => contactId);
}

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("reads every contact once when the cursor's contact is deleted", async () => {
  const spaceId = await createSpace("pages");
  const names = ["Ada", "Ben", "Cleo", "Dev", "Eve"];
  for (const name of names) {
    await add(spaceId, name);
  }

  const first = await listContactsAfter({ spaceId, limit: 2 });
  expect(first.contacts).toHaveLength(2);
  const cursor = first.nextCursor;
  if (!cursor) throw new Error("Expected a next page");
  await run(deleteContact({ spaceId, id: cursor }));

  const second = await listContactsAfter({ spaceId, cursor, limit: 2 });
  const third = await listContactsAfter({
    spaceId,
    cursor: second.nextCursor ?? undefined,
    limit: 2,
  });

  expect(third.nextCursor).toBeNull();
  expect(
    [...first.contacts, ...second.contacts, ...third.contacts]
      .map(({ name }) => name)
      .sort(),
  ).toEqual(names);
});

test("filters by address and by group", async () => {
  const spaceId = await createSpace("filters");
  const ada = await add(spaceId, "Ada");
  await add(spaceId, "Ben");
  const group = await prisma.contactGroup.create({
    data: {
      spaceId,
      name: "Committee",
      members: { create: { contactId: ada } },
    },
  });

  const byEmail = await listContactsAfter({
    spaceId,
    email: "ADA@example.com",
    limit: 20,
  });
  const byGroup = await listContactsAfter({
    spaceId,
    groupId: group.id,
    limit: 20,
  });

  for (const { contacts } of [byEmail, byGroup]) {
    expect(contacts).toMatchObject([
      { id: ada, groups: [{ id: group.id, name: "Committee" }] },
    ]);
  }
});

test("a space cannot reach another space's contacts", async () => {
  const theirs = await createSpace("theirs");
  const mine = await createSpace("mine");
  const id = await add(theirs, "Ada");
  const group = await prisma.contactGroup.create({
    data: {
      spaceId: theirs,
      name: "Committee",
      members: { create: { contactId: id } },
    },
  });

  expect(await getContact({ spaceId: mine, id })).toBeNull();
  expect(
    (await listContactsAfter({ spaceId: mine, groupId: group.id, limit: 20 }))
      .contacts,
  ).toEqual([]);
  await expect(
    run(updateContact({ spaceId: mine, id, name: "Changed" })),
  ).rejects.toMatchObject({ _tag: "ContactNotFoundError" });
  await expect(run(deleteContact({ spaceId: mine, id }))).rejects.toMatchObject(
    { _tag: "ContactNotFoundError" },
  );
  expect(await getContact({ spaceId: theirs, id })).toMatchObject({
    name: "Ada",
  });
});

test("an update keeps the field it leaves out", async () => {
  const spaceId = await createSpace("update");
  const id = await add(spaceId, "Ada");
  await add(spaceId, "Ben");

  await run(updateContact({ spaceId, id, name: "Ada Lovelace" }));
  await run(updateContact({ spaceId, id, email: "lovelace@example.com" }));
  expect(await getContact({ spaceId, id })).toMatchObject({
    name: "Ada Lovelace",
    email: "lovelace@example.com",
  });

  await expect(
    run(updateContact({ spaceId, id, email: "ben@example.com" })),
  ).rejects.toMatchObject({ _tag: "ContactEmailTakenError" });
});

test("contacts need collaboration once a space has several members", async () => {
  const spaceId = await createSpace("access");
  await prisma.space.update({
    where: { id: spaceId },
    data: { shared: false },
  });
  expect(await hasContactsAccess({ spaceId })).toBe(true);

  const member = await createUserInDb({
    email: `contacts-api-member-${runId}@example.com`,
    name: "Member",
  });
  createdUserIds.push(member.id);
  await prisma.spaceMember.create({
    data: { spaceId, userId: member.id, role: "MEMBER" },
  });
  expect(await hasContactsAccess({ spaceId })).toBe(false);

  await prisma.space.update({ where: { id: spaceId }, data: { shared: true } });
  expect(await hasContactsAccess({ spaceId })).toBe(true);
});
