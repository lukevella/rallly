import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import type { Effect as EffectType } from "effect";
import { Effect } from "effect";
import { MAX_POLL_OPTIONS } from "@/features/poll/constants";
import { createPoll, updatePoll } from "@/features/poll/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { Database } from "@/lib/effect/db";
import { createUserInDb, upgradeSpaceToPro } from "./test-utils";

// The public API cannot be reached here (its rate limiter fails closed
// without a KV store), so the edits its endpoints make are exercised directly
// against the database.

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

const slot = (day: number) => ({
  startTime: new Date(Date.UTC(2035, 2, day, 9)),
  duration: 60,
});

function run<A, E>(effect: EffectType.Effect<A, E, Database>) {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Database.layer(() => prisma))),
  );
}

async function createSpacePoll(name: string) {
  const user = await createUserInDb({
    email: `update-poll-api-${name}-${runId}@example.com`,
    name,
  });
  createdUserIds.push(user.id);
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });
  const spaceId = space.id as AuthorizedSpaceId;
  const poll = await run(
    createPoll({
      userId: user.id,
      spaceId,
      title: "Kickoff",
      description: "Bring notes",
      timeZone: "Europe/London",
      options: [slot(1), slot(2)],
    }),
  );
  return { spaceId, poll };
}

const loadPoll = (id: string) =>
  prisma.poll.findUniqueOrThrow({
    where: { id },
    include: { options: { orderBy: { startTime: "asc" } }, votes: true },
  });

test.afterAll(async () => {
  await prisma.poll.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("changes options and keeps the votes on the others", async () => {
  const { spaceId, poll } = await createSpacePoll("options");
  const [first, second] = poll.options;
  await prisma.participant.create({
    data: {
      name: "Alice",
      locale: "en",
      token: `update-poll-api-${runId}`,
      pollId: poll.id,
      votes: {
        create: [first, second].map((option) => ({
          optionId: option.id,
          pollId: poll.id,
          type: "yes" as const,
        })),
      },
    },
  });

  const result = await run(
    updatePoll({
      userId: null,
      input: {
        pollId: poll.id,
        description: null,
        optionsToDelete: [first.id],
      },
      // The second is already on the poll, and the third is sent twice.
      space: { id: spaceId, optionsToAdd: [slot(2), slot(3), slot(3)] },
    }),
  );
  expect(result).toMatchObject({ ok: true });

  const after = await loadPoll(poll.id);
  expect(after).toMatchObject({
    title: "Kickoff",
    description: null,
    timeZone: "Europe/London",
  });
  expect(after.options.map(({ startTime }) => startTime)).toEqual([
    slot(2).startTime,
    slot(3).startTime,
  ]);
  expect(after.options[0].id).toBe(second.id);
  expect(after.votes.map(({ optionId }) => optionId)).toEqual([second.id]);
});

test("never changes the kind of the poll", async () => {
  const { spaceId, poll } = await createSpacePoll("kind");
  // Older polls can mix time slots with all-day options.
  await prisma.option.create({
    data: { pollId: poll.id, startTime: slot(5).startTime, duration: 0 },
  });
  const before = await loadPoll(poll.id);

  await expect(
    run(
      updatePoll({
        userId: null,
        input: { pollId: poll.id },
        space: { id: spaceId, optionsToAdd: [{ ...slot(6), duration: 0 }] },
      }),
    ),
  ).rejects.toMatchObject({ _tag: "PollOptionKindMismatchError" });
  expect(
    await run(
      updatePoll({
        userId: null,
        input: {
          pollId: poll.id,
          optionsToDelete: poll.options.map(({ id }) => id),
        },
        space: { id: spaceId, optionsToAdd: [] },
      }),
    ),
  ).toEqual({ ok: false, error: { code: "NO_OPTIONS" } });

  expect(await loadPoll(poll.id)).toEqual(before);
});

test("a refused edit changes nothing", async () => {
  const { spaceId, poll } = await createSpacePoll("refused");
  const other = await createSpacePoll("other");
  const before = await loadPoll(poll.id);
  const edit = (
    space: { id: AuthorizedSpaceId; optionsToAdd: ReturnType<typeof slot>[] },
    optionsToDelete?: string[],
  ) =>
    run(
      updatePoll({
        userId: null,
        input: { pollId: poll.id, title: "Changed", optionsToDelete },
        space,
      }),
    );
  const none = { id: spaceId, optionsToAdd: [] };

  expect(await edit({ ...none, id: other.spaceId })).toBeNull();
  await expect(
    edit(none, [poll.options[0].id, other.poll.options[0].id]),
  ).rejects.toMatchObject({ _tag: "PollOptionNotFoundError" });
  await expect(
    edit({
      id: spaceId,
      optionsToAdd: Array.from({ length: MAX_POLL_OPTIONS - 1 }, (_, index) =>
        slot(index + 3),
      ),
    }),
  ).rejects.toMatchObject({ _tag: "TooManyPollOptionsError" });
  expect(
    await edit(
      none,
      poll.options.map(({ id }) => id),
    ),
  ).toEqual({ ok: false, error: { code: "NO_OPTIONS" } });

  expect(await loadPoll(poll.id)).toEqual(before);

  await prisma.poll.update({
    where: { id: poll.id },
    data: { deleted: true, deletedAt: new Date() },
  });
  expect(await edit(none)).toBeNull();
});
