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

const add =
  (...options: ReturnType<typeof slot>[]) =>
  () => ({ ok: true as const, options });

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
      space: {
        id: spaceId,
        readOptionsToAdd: add(slot(2), slot(3), slot(3)),
      },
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

  expect(
    await run(
      updatePoll({
        userId: null,
        input: {
          pollId: poll.id,
          optionsToDelete: poll.options.map(({ id }) => id),
        },
        space: { id: spaceId },
      }),
    ),
  ).toEqual({ ok: false, error: { code: "NO_OPTIONS" } });

  expect(await loadPoll(poll.id)).toEqual(before);
});

test("reads added options against the poll as locked", async () => {
  const { spaceId, poll } = await createSpacePoll("zone");
  const before = await loadPoll(poll.id);
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked = () => {};
  const isLocked = new Promise<void>((resolve) => {
    locked = resolve;
  });
  // A zone change that has not committed when the options are sent.
  const zoneChange = prisma.$transaction(async (tx) => {
    await tx.poll.update({
      where: { id: poll.id },
      data: { timeZone: "America/New_York" },
    });
    locked();
    await released;
  });
  await isLocked;

  let seen: unknown;
  const edit = run(
    updatePoll({
      userId: null,
      input: { pollId: poll.id },
      space: {
        id: spaceId,
        readOptionsToAdd: ({ kind, timeZone, floating }) => {
          seen = { kind, timeZone, floating };
          return { ok: false, message: "No" };
        },
      },
    }),
  ).catch((error: unknown) => error);
  await expect
    .poll(async () => {
      const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      return row.waiting;
    })
    .toBeGreaterThan(0);
  release();
  await zoneChange;

  expect(await edit).toMatchObject({
    _tag: "InvalidPollOptionsError",
    message: "No",
  });
  expect(seen).toEqual({
    kind: "time",
    timeZone: "America/New_York",
    floating: false,
  });
  expect((await loadPoll(poll.id)).options).toEqual(before.options);
});

test("refuses a display zone the poll can't have", async () => {
  const { spaceId, poll } = await createSpacePoll("display-zone");
  const edit = () =>
    run(
      updatePoll({
        userId: null,
        input: {
          pollId: poll.id,
          title: "Changed",
          displayTimeZone: "Asia/Tokyo",
        },
        space: { id: spaceId },
      }),
    );

  for (const data of [
    { kind: "date" as const, timeZone: null, floating: false },
    { kind: "time" as const, timeZone: null, floating: true },
  ]) {
    await prisma.poll.update({ where: { id: poll.id }, data });
    await expect(edit()).rejects.toMatchObject({
      _tag: "DisplayTimeZoneNotSupportedError",
    });
    expect((await loadPoll(poll.id)).title).toBe("Kickoff");
  }

  await prisma.poll.update({
    where: { id: poll.id },
    data: { timeZone: "Europe/London", floating: false },
  });
  expect(await edit()).toMatchObject({ ok: true });
  expect((await loadPoll(poll.id)).displayTimeZone).toBe("Asia/Tokyo");
});

test("a refused edit changes nothing", async () => {
  const { spaceId, poll } = await createSpacePoll("refused");
  const other = await createSpacePoll("other");
  const before = await loadPoll(poll.id);
  const edit = (
    space: {
      id: AuthorizedSpaceId;
      readOptionsToAdd?: ReturnType<typeof add>;
    },
    optionsToDelete?: string[],
  ) =>
    run(
      updatePoll({
        userId: null,
        input: { pollId: poll.id, title: "Changed", optionsToDelete },
        space,
      }),
    );
  const none = { id: spaceId };

  expect(await edit({ ...none, id: other.spaceId })).toBeNull();
  await expect(
    edit(none, [poll.options[0].id, other.poll.options[0].id]),
  ).rejects.toMatchObject({ _tag: "PollOptionNotFoundError" });
  await expect(
    edit({
      id: spaceId,
      readOptionsToAdd: add(
        ...Array.from({ length: MAX_POLL_OPTIONS - 1 }, (_, index) =>
          slot(index + 3),
        ),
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
