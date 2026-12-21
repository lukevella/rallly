import "server-only";

import type { SpaceTier, SpaceType } from "@rallly/database";
import { Clock, Data, Effect } from "effect";
import { after } from "next/server";
import { resolveSpaceTier } from "@/features/billing/utils";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { createSpaceDTO } from "@/features/space/utils";
import { batch, Database, fromPrisma } from "@/lib/effect/db";
import {
  deleteStoredAsset,
  replaceStoredAsset,
} from "@/lib/storage/asset-upload";

/** No space has this id: deleted elsewhere, or never existed. */
export class SpaceNotFoundError extends Data.TaggedError(
  "SpaceNotFoundError",
) {}

/** The owner tried to leave; ownership has to be transferred first. */
export class SpaceOwnerCannotLeaveError extends Data.TaggedError(
  "SpaceOwnerCannotLeaveError",
) {}

/** The user is not a member of the space they tried to leave. */
export class NotSpaceMemberError extends Data.TaggedError(
  "NotSpaceMemberError",
) {}

/** The user has no other space to make active, so cannot leave this one. */
export class LastSpaceError extends Data.TaggedError("LastSpaceError") {}

export const createSpace = Effect.fn("space.createSpace")(function* ({
  name = "Personal",
  ownerId,
  // Stored as what reads resolve an unpaid space to, so the row matches
  // behavior on instances without billing
  tier = resolveSpaceTier("hobby"),
  spaceType,
  industry,
}: {
  name?: string;
  ownerId: string;
  tier?: SpaceTier;
  spaceType?: SpaceType;
  industry?: string | null;
}) {
  const { client: db } = yield* Database;

  const policy = yield* fromPrisma(() => getInstancePolicy());
  const now = new Date(yield* Clock.currentTimeMillis);

  const space = yield* fromPrisma(() =>
    db.space.create({
      data: {
        name,
        ownerId,
        tier,
        spaceType,
        industry,
        // New spaces start unshared; sharing everything is opt-in. Matches
        // the column default — explicit here so the decision is visible in
        // code, not just the schema. Stored as shared where the policy forces
        // it so the row matches what reads coerce it to.
        shared: policy.spacesAlwaysShared,
        members: {
          create: {
            userId: ownerId,
            role: "ADMIN",
            lastSelectedAt: now,
          },
        },
      },
    }),
  );

  return createSpaceDTO({
    space: {
      ...space,
      role: "ADMIN",
      memberCount: 1,
      seatCount: 1,
    },
    policy,
  });
});

export const updateSpace = Effect.fn("space.updateSpace")(function* ({
  spaceId,
  name,
  primaryColor,
}: {
  spaceId: string;
  name?: string;
  primaryColor?: string | null;
}) {
  const { client: db } = yield* Database;

  yield* fromPrisma(() =>
    db.space.update({
      where: { id: spaceId },
      data: {
        ...(name !== undefined && { name }),
        ...(primaryColor !== undefined && { primaryColor }),
      },
    }),
  );
});

export const updateSpaceShowBranding = Effect.fn(
  "space.updateSpaceShowBranding",
)(function* ({
  spaceId,
  showBranding,
}: {
  spaceId: string;
  showBranding: boolean;
}) {
  const { client: db } = yield* Database;

  yield* fromPrisma(() =>
    db.space.update({
      where: { id: spaceId },
      data: { showBranding },
    }),
  );
});

export const updateSpaceHideAttribution = Effect.fn(
  "space.updateSpaceHideAttribution",
)(function* ({
  spaceId,
  hideAttribution,
}: {
  spaceId: string;
  hideAttribution: boolean;
}) {
  const { client: db } = yield* Database;

  yield* fromPrisma(() =>
    db.space.update({
      where: { id: spaceId },
      data: { hideAttribution },
    }),
  );
});

export const updateSpaceShared = Effect.fn("space.updateSpaceShared")(
  function* ({ spaceId, shared }: { spaceId: string; shared: boolean }) {
    const { client: db } = yield* Database;

    yield* fromPrisma(() =>
      db.space.update({
        where: { id: spaceId },
        data: { shared },
      }),
    );
  },
);

export const updateSpaceImage = Effect.fn("space.updateSpaceImage")(function* ({
  spaceId,
  imageKey,
}: {
  spaceId: string;
  imageKey: string | null;
}) {
  const { client: db } = yield* Database;

  const space = yield* fromPrisma(() =>
    db.space.findUnique({
      where: { id: spaceId },
      select: { image: true },
    }),
  );

  // Only the Prisma write in `persist` can reject: the old asset is
  // deleted in an `after()` hook.
  yield* fromPrisma(() =>
    replaceStoredAsset({
      currentKey: space?.image,
      nextKey: imageKey,
      persist: async () => {
        await db.space.update({
          where: { id: spaceId },
          data: { image: imageKey },
        });
      },
    }),
  );
});

export const deleteSpace = Effect.fn("space.deleteSpace")(function* ({
  spaceId,
}: {
  spaceId: string;
}) {
  const { client: db } = yield* Database;

  const deletedSpace = yield* fromPrisma(() =>
    db.space.delete({
      where: { id: spaceId },
    }),
  );

  const imageKey = deletedSpace.image;

  if (imageKey) {
    yield* Effect.sync(() => after(() => deleteStoredAsset(imageKey)));
  }
});

/**
 * Removes the user's membership of a space and makes their most recently
 * selected remaining space the active one. The owner cannot leave (ownership
 * must be transferred first), and neither can a user with no other space.
 * Returns the space's member count after the user has left.
 */
export const leaveSpace = Effect.fn("space.leaveSpace")(function* ({
  userId,
  spaceId,
}: {
  userId: string;
  spaceId: string;
}) {
  const { client: db } = yield* Database;

  const space = yield* fromPrisma(() =>
    db.space.findUnique({
      where: { id: spaceId },
      select: { ownerId: true },
    }),
  );

  if (!space) {
    return yield* new SpaceNotFoundError();
  }

  if (space.ownerId === userId) {
    return yield* new SpaceOwnerCannotLeaveError();
  }

  const member = yield* fromPrisma(() =>
    db.spaceMember.findFirst({
      where: { spaceId, userId },
      select: { id: true },
    }),
  );

  if (!member) {
    return yield* new NotSpaceMemberError();
  }

  const nextActiveMember = yield* fromPrisma(() =>
    db.spaceMember.findFirst({
      where: { userId, NOT: { spaceId } },
      orderBy: { lastSelectedAt: "desc" },
      select: { id: true },
    }),
  );

  if (!nextActiveMember) {
    return yield* new LastSpaceError();
  }

  const now = new Date(yield* Clock.currentTimeMillis);

  yield* batch((db) => [
    db.spaceMember.delete({ where: { id: member.id } }),
    db.spaceMember.update({
      where: { id: nextActiveMember.id },
      data: { lastSelectedAt: now },
    }),
  ]);

  const memberCount = yield* fromPrisma(() =>
    db.spaceMember.count({ where: { spaceId } }),
  );

  return { memberCount };
});
