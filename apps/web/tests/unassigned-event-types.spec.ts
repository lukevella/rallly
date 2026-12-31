import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import { getEventTypes } from "@/features/event-types/data";
import { assignEventType } from "@/features/event-types/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

// Against the database rather than the page, which only exists in development.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

function run<A, E>(effect: EffectType.Effect<A, E, Database>) {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma))),
  );
}

async function createUser(name: string) {
  const user = await createUserInDb({
    email: `event-types-${name}-${runId}@example.com`,
    name,
  });
  createdUserIds.push(user.id);
  return user;
}

test("an unassigned event type is listed for admins and goes to one member", async () => {
  const owner = await createUser("owner");
  const member = await createUser("member");
  const outsider = await createUser("outsider");
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: owner.id },
  });
  const spaceId = space.id as AuthorizedSpaceId;
  await prisma.space.update({
    where: { id: spaceId },
    data: { tier: "pro" },
  });
  await prisma.spaceMember.create({
    data: { spaceId, userId: member.id, role: "MEMBER" },
  });
  const { id } = await prisma.eventType.create({
    data: { spaceId, hostId: null, name: "Orphan type", duration: 30 },
  });

  const names = (types: { name: string }[]) => types.map(({ name }) => name);
  const adminScope = { spaceId, createdBy: owner.id, managesUnassigned: true };
  expect(names(await getEventTypes(adminScope))).toEqual(["Orphan type"]);
  expect(await getEventTypes({ spaceId, createdBy: member.id })).toEqual([]);

  await expect(
    run(
      assignEventType({ spaceId, id, fromUserId: null, toUserId: outsider.id }),
    ),
  ).rejects.toMatchObject({ _tag: "NotSpaceMemberError" });

  await run(
    assignEventType({ spaceId, id, fromUserId: null, toUserId: member.id }),
  );
  expect(names(await getEventTypes({ spaceId, createdBy: member.id }))).toEqual(
    ["Orphan type"],
  );
  expect(await getEventTypes(adminScope)).toEqual([]);

  // Refused for who still sees it unassigned
  await expect(
    run(assignEventType({ spaceId, id, fromUserId: null, toUserId: owner.id })),
  ).rejects.toMatchObject({ _tag: "EventTypeHostChangedError" });

  // From its host to someone else
  await run(
    assignEventType({
      spaceId,
      id,
      fromUserId: member.id,
      toUserId: owner.id,
    }),
  );
  expect(names(await getEventTypes({ spaceId, createdBy: owner.id }))).toEqual([
    "Orphan type",
  ]);
});
