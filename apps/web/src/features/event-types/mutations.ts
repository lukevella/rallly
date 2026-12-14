import "server-only";

import { Prisma, prisma } from "@rallly/database";
import type { EventTypeInput } from "@/features/event-types/schema";
import type { AuthorizedSpaceId } from "@/features/space/types";

export async function createEventType({
  spaceId,
  hostId,
  input,
}: {
  spaceId: AuthorizedSpaceId;
  hostId: string;
  input: EventTypeInput;
}) {
  const created = await prisma.eventType.create({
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
  });

  return created.id;
}

/**
 * Scoped by space in the where clause, so an id from another space or an
 * already deleted event type updates nothing. Returns whether a row changed.
 */
export async function updateEventType({
  spaceId,
  id,
  input,
}: {
  spaceId: AuthorizedSpaceId;
  id: string;
  input: EventTypeInput;
}) {
  const { count } = await prisma.eventType.updateMany({
    where: { id, spaceId, deleted: false },
    data: {
      name: input.name,
      duration: input.duration,
      capacity: input.capacity,
      description: input.description,
      location: input.location ?? Prisma.JsonNull,
    },
  });

  return count > 0;
}

/**
 * Scoped by space in the where clause, so an id from another space or an
 * already deleted event type deletes nothing. Returns whether a row changed.
 */
export async function softDeleteEventType({
  spaceId,
  id,
}: {
  spaceId: AuthorizedSpaceId;
  id: string;
}) {
  const { count } = await prisma.eventType.updateMany({
    where: { id, spaceId, deleted: false },
    data: { deleted: true, deletedAt: new Date() },
  });

  return count > 0;
}
