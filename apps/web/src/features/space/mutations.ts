import "server-only";

import type { SpaceTier, SpaceType } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Clock, Data, Effect } from "effect";
import { updateTag } from "next/cache";
import { after } from "next/server";
import { resolveSpaceTier } from "@/features/billing/utils";
import {
  deleteMemberContacts,
  lockSpaceContacts,
  mergeMemberContacts,
} from "@/features/contact-ownership/mutations";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { scheduledEventTag } from "@/features/scheduled-event/constants";
import {
  NotSpaceMemberError,
  queueContentUnassignedEmails,
  sendMemberEventsCanceledEmails,
  unassignMemberContent,
} from "@/features/space/member/mutations";
import { createSpaceDTO } from "@/features/space/utils";
import { fromPrisma, query, transaction, txQuery } from "@/lib/effect/db";
import {
  deleteStoredAsset,
  replaceStoredAsset,
} from "@/lib/storage/asset-upload";

const logger = createLogger("space/mutations");

/** No space has this id: deleted elsewhere, or never existed. */
export class SpaceNotFoundError extends Data.TaggedError(
  "SpaceNotFoundError",
) {}

/** The owner tried to leave; ownership has to be transferred first. */
export class SpaceOwnerCannotLeaveError extends Data.TaggedError(
  "SpaceOwnerCannotLeaveError",
) {}

/** Sharing the space would take members' contacts from them, unconfirmed. */
export class SharingContactsUnconfirmedError extends Data.TaggedError(
  "SharingContactsUnconfirmedError",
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
  const policy = yield* fromPrisma(() => getInstancePolicy());
  const now = new Date(yield* Clock.currentTimeMillis);

  const space = yield* query((db) =>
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
  yield* query((db) =>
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
  yield* query((db) =>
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
  yield* query((db) =>
    db.space.update({
      where: { id: spaceId },
      data: { hideAttribution },
    }),
  );
});

export const updateSpaceSelfManagedParticipantEmails = Effect.fn(
  "space.updateSpaceSelfManagedParticipantEmails",
)(function* ({ spaceId, enabled }: { spaceId: string; enabled: boolean }) {
  yield* query((db) =>
    db.space.update({
      where: { id: spaceId },
      data: { selfManagedParticipantEmails: enabled },
    }),
  );
});

/**
 * Turns collaboration on or off. On, members' contacts become one address book
 * that is the space's, which can't be undone: with other members and any
 * contacts or groups, it fails with `SharingContactsUnconfirmedError` unless
 * the user has confirmed. Off, the address book is the owner's without a write.
 */
export const updateSpaceShared = Effect.fn("space.updateSpaceShared")(
  function* ({
    spaceId,
    shared,
    contactsConfirmed,
  }: {
    spaceId: string;
    shared: boolean;
    contactsConfirmed: boolean;
  }) {
    yield* transaction(
      Effect.gen(function* () {
        const space = yield* lockSpaceContacts({ spaceId });
        if (space.shared === shared) {
          return;
        }
        if (shared && !contactsConfirmed) {
          const affected = yield* txQuery((tx) =>
            tx.space.findFirst({
              where: {
                id: spaceId,
                members: { some: { userId: { not: space.ownerId } } },
                OR: [
                  { contacts: { some: {} } },
                  { contactGroups: { some: {} } },
                ],
              },
              select: { id: true },
            }),
          );
          if (affected) {
            return yield* new SharingContactsUnconfirmedError();
          }
        }
        yield* txQuery((tx) =>
          tx.space.update({
            where: { id: spaceId },
            data: { shared },
          }),
        );
        if (shared) {
          yield* mergeMemberContacts({ spaceId });
        }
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
  const space = yield* query((db) =>
    db.space.findUnique({
      where: { id: spaceId },
      select: { image: true },
    }),
  );

  // Only the Prisma write in `persist` can reject: the old asset is
  // deleted in an `after()` hook.
  yield* query((db) =>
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

/** Deletes a space and everything in it. */
export const deleteSpace = Effect.fn("space.deleteSpace")(function* ({
  spaceId,
}: {
  spaceId: string;
}) {
  const deletedSpace = yield* transaction(
    Effect.gen(function* () {
      // First, so no poll can be added behind this.
      yield* txQuery(
        (tx) =>
          tx.$queryRaw`SELECT id FROM spaces WHERE id = ${spaceId} FOR UPDATE`,
      );
      // Deleting a space only unlinks its polls.
      yield* txQuery((tx) => tx.poll.deleteMany({ where: { spaceId } }));
      return yield* txQuery((tx) =>
        tx.space.delete({ where: { id: spaceId } }),
      );
    }),
    { timeout: 30_000 },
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
 * What they created stays in the space without an owner. Their own contacts and
 * groups are deleted; those of a shared space stay.
 * Returns the space's member count after the user has left.
 */
export const leaveSpace = Effect.fn("space.leaveSpace")(function* ({
  userId,
  spaceId,
  timeZone,
}: {
  userId: string;
  spaceId: string;
  /** Decides which of their all-day events are still ahead. */
  timeZone: string;
}) {
  const space = yield* query((db) =>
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

  const member = yield* query((db) =>
    db.spaceMember.findFirst({
      where: { spaceId, userId },
      select: { id: true, user: { select: { name: true, email: true } } },
    }),
  );

  if (!member) {
    return yield* new NotSpaceMemberError();
  }

  const nextActiveMember = yield* query((db) =>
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

  const { contentIds, canceledEventIds } = yield* transaction(
    Effect.gen(function* () {
      yield* lockSpaceContacts({ spaceId });
      yield* txQuery((tx) =>
        tx.spaceMember.delete({ where: { id: member.id } }),
      );
      const unassigned = yield* unassignMemberContent({
        spaceId,
        userId,
        now,
        timeZone,
      });
      yield* deleteMemberContacts({ spaceId, userId });
      yield* txQuery((tx) =>
        tx.spaceMember.update({
          where: { id: nextActiveMember.id },
          data: { lastSelectedAt: now },
        }),
      );
      return unassigned;
    }),
  );

  yield* sendMemberEventsCanceledEmails({
    eventIds: canceledEventIds,
    host: member.user,
  });

  yield* Effect.sync(() => {
    for (const eventId of contentIds.eventIds) {
      updateTag(scheduledEventTag(eventId));
    }
    // The only record of whose content it was.
    logger.info(
      { spaceId, userId, ...contentIds, canceledEventIds },
      "Member left space",
    );
  });

  if (contentIds.pollIds.length > 0) {
    yield* queueContentUnassignedEmails({
      spaceIds: [spaceId],
      actorId: userId,
    });
  }

  const memberCount = yield* query((db) =>
    db.spaceMember.count({ where: { spaceId } }),
  );

  return { memberCount };
});
