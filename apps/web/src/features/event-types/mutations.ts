import "server-only";

import { Prisma } from "@rallly/database";
import { Clock, Data, Effect } from "effect";
import type { EventTypeInput } from "@/features/event-types/schema";
import {
  lockAssignee,
  lockMembership,
} from "@/features/space/member/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { query, transaction, txQuery } from "@/lib/effect/db";

/**
 * No live event type in the space has this id: deleted already, from
 * another space, or never existed.
 */
export class EventTypeNotFoundError extends Data.TaggedError(
  "EventTypeNotFoundError",
) {}

/** The event type has another host by now, or is not in the space. */
export class EventTypeHostChangedError extends Data.TaggedError(
  "EventTypeHostChangedError",
) {}

export const createEventType = Effect.fn("eventTypes.createEventType")(
  function* ({
    spaceId,
    hostId,
    input,
  }: {
    spaceId: AuthorizedSpaceId;
    hostId: string;
    input: EventTypeInput;
  }) {
    const created = yield* transaction(
      Effect.gen(function* () {
        yield* lockMembership({ spaceId, userId: hostId });
        return yield* txQuery((tx) =>
          tx.eventType.create({
            data: {
              spaceId,
              hostId,
              name: input.name,
              duration: input.duration,
              capacity: input.capacity,
              description: input.description,
              location: input.location ?? Prisma.JsonNull,
            },
            select: { id: true },
          }),
        );
      }),
    );

    return created.id;
  },
);

/**
 * Scoped by space in the where clause, so an id from another space or an
 * already deleted event type updates nothing and fails as not found.
 */
export const updateEventType = Effect.fn("eventTypes.updateEventType")(
  function* ({
    spaceId,
    id,
    input,
  }: {
    spaceId: AuthorizedSpaceId;
    id: string;
    input: EventTypeInput;
  }) {
    const { count } = yield* query((db) =>
      db.eventType.updateMany({
        where: { id, spaceId, deleted: false },
        data: {
          name: input.name,
          duration: input.duration,
          capacity: input.capacity,
          description: input.description,
          location: input.location ?? Prisma.JsonNull,
        },
      }),
    );

    if (count === 0) {
      return yield* new EventTypeNotFoundError();
    }
  },
);

/**
 * Scoped by space in the where clause, so an id from another space or an
 * already deleted event type deletes nothing and fails as not found.
 */
export const softDeleteEventType = Effect.fn("eventTypes.softDeleteEventType")(
  function* ({ spaceId, id }: { spaceId: AuthorizedSpaceId; id: string }) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const { count } = yield* query((db) =>
      db.eventType.updateMany({
        where: { id, spaceId, deleted: false },
        data: { deleted: true, deletedAt: now },
      }),
    );

    if (count === 0) {
      return yield* new EventTypeNotFoundError();
    }
  },
);

/**
 * Makes a member the host of an event type, whether or not it has one now.
 * Fails with `EventTypeHostChangedError` when it is no longer `fromUserId`'s,
 * and with `NotSpaceMemberError` when the member can't take it.
 */
export const assignEventType = Effect.fn("eventTypes.assignEventType")(
  function* ({
    spaceId,
    id,
    fromUserId,
    toUserId,
  }: {
    spaceId: AuthorizedSpaceId;
    id: string;
    /** Null for an event type nobody is assigned to. */
    fromUserId: string | null;
    toUserId: string;
  }) {
    yield* transaction(
      Effect.gen(function* () {
        yield* lockAssignee({ spaceId, userId: toUserId });
        const { count } = yield* txQuery((tx) =>
          tx.eventType.updateMany({
            where: { id, spaceId, hostId: fromUserId, deleted: false },
            data: { hostId: toUserId },
          }),
        );
        if (count === 0) {
          return yield* new EventTypeHostChangedError();
        }
      }),
    );
  },
);
