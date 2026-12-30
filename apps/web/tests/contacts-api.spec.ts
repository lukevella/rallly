import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import {
  getApiContactScope,
  getContact,
  listContactsAfter,
} from "@/features/contact/data";
import {
  createContact,
  deleteContact,
  updateContact,
} from "@/features/contact/mutations";
import type { ContactMember } from "@/features/contact/types";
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

function add(member: ContactMember, name: string) {
  return run(
    createContact({
      ...member,
      email: `${name.toLowerCase()}@example.com`,
      name,
      source: "api",
    }),
  ).then(({ contactId }) => contactId);
}

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("reads every contact once when the cursor's contact is deleted", async () => {
  const { member, scope } = await createSpace("pages");
  const names = ["Ada", "Ben", "Cleo", "Dev", "Eve"];
  for (const name of names) {
    await add(member, name);
  }

  const first = await listContactsAfter({ scope, limit: 2 });
  expect(first.contacts).toHaveLength(2);
  const cursor = first.nextCursor;
  if (!cursor) throw new Error("Expected a next page");
  await run(deleteContact({ ...member, id: cursor }));

  const second = await listContactsAfter({ scope, cursor, limit: 2 });
  const third = await listContactsAfter({
    scope,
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
  const { member, scope } = await createSpace("filters");
  const ada = await add(member, "Ada");
  await add(member, "Ben");
  const group = await prisma.contactGroup.create({
    data: {
      spaceId: scope.spaceId,
      name: "Committee",
      members: { create: { contactId: ada } },
    },
  });

  const byEmail = await listContactsAfter({
    scope,
    email: "ADA@example.com",
    limit: 20,
  });
  const byGroup = await listContactsAfter({
    scope,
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
  const id = await add(theirs.member, "Ada");
  const group = await prisma.contactGroup.create({
    data: {
      spaceId: theirs.scope.spaceId,
      name: "Committee",
      members: { create: { contactId: id } },
    },
  });

  expect(await getContact({ scope: mine.scope, id })).toBeNull();
  expect(
    (
      await listContactsAfter({
        scope: mine.scope,
        groupId: group.id,
        limit: 20,
      })
    ).contacts,
  ).toEqual([]);
  await expect(
    run(updateContact({ ...mine.member, id, name: "Changed" })),
  ).rejects.toMatchObject({ _tag: "ContactNotFoundError" });
  await expect(
    run(deleteContact({ ...mine.member, id })),
  ).rejects.toMatchObject({ _tag: "ContactNotFoundError" });
  expect(await getContact({ scope: theirs.scope, id })).toMatchObject({
    name: "Ada",
  });
});

test("an update keeps the field it leaves out", async () => {
  const { member, scope } = await createSpace("update");
  const id = await add(member, "Ada");
  await add(member, "Ben");

  await run(updateContact({ ...member, id, name: "Ada Lovelace" }));
  await run(updateContact({ ...member, id, email: "lovelace@example.com" }));
  expect(await getContact({ scope, id })).toMatchObject({
    name: "Ada Lovelace",
    email: "lovelace@example.com",
  });

  await expect(
    run(updateContact({ ...member, id, email: "ben@example.com" })),
  ).rejects.toMatchObject({ _tag: "ContactEmailTakenError" });
});
