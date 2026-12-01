import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/lib/tenant-scope";
import {
  FEED_HIDDEN_ACTIVITY_TYPES,
  isFeedEvent,
  parsePollActivity,
} from "./schema";

/**
 * Latest activity for a poll, newest first; every row when no limit is
 * given. Rows whose type or payload this
 * version of the vocabulary can't interpret are skipped rather than failing
 * the feed.
 */
export async function listPollActivity({
  pollId,
  spaceId,
  participantId,
  limit,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
  /** Only the events about this response. */
  participantId?: string;
  limit?: number;
}) {
  const rows = await prisma.pollActivity.findMany({
    where: {
      pollId,
      type: { notIn: [...FEED_HIDDEN_ACTIVITY_TYPES] },
      ...(participantId && { participantId }),
      poll: {
        spaceId,
        deleted: false,
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });

  return rows.flatMap((row) => {
    const event = parsePollActivity(row);
    return event && isFeedEvent(event)
      ? [{ id: row.id, createdAt: row.createdAt, event }]
      : [];
  });
}
