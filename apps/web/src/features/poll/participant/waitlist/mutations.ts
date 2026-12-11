import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@rallly/database";

/** Caller holds the poll row lock. Null quota means every waiter gets a seat. */
export async function promoteWaitlist(
  tx: Prisma.TransactionClient,
  pollId: string,
  optionIds?: string[],
) {
  const entries = await tx.waitlistEntry.findMany({
    where: {
      option: { pollId },
      ...(optionIds && { optionId: { in: optionIds } }),
    },
    orderBy: { id: "asc" },
    select: { id: true, optionId: true, participantId: true },
  });

  for (const entry of entries) {
    // Recheck the wall clock for every promotion, including after lock waits.
    const [poll] = await tx.$queryRaw<{ max: number | null }[]>`
      SELECT max_participants_per_option AS max FROM polls
      WHERE id = ${pollId} AND status = 'open' AND deleted = false
        AND (deadline IS NULL OR deadline > (clock_timestamp() AT TIME ZONE 'UTC'))
    `;
    if (!poll) break;

    const existing = await tx.vote.findFirst({
      where: {
        participantId: entry.participantId,
        optionId: entry.optionId,
        type: "yes",
      },
      select: { id: true },
    });
    if (!existing) {
      if (poll.max !== null) {
        const count = await tx.vote.count({
          where: { pollId, optionId: entry.optionId, type: "yes" },
        });
        if (count >= poll.max) continue;
      }
      // Check the deadline in the same statement that awards the seat: a
      // count or other work above may itself have crossed the deadline.
      const awarded = await tx.$queryRaw<{ id: string }[]>`
        WITH eligible AS MATERIALIZED (
          SELECT id FROM polls WHERE id = ${pollId} AND status = 'open'
            AND deleted = false
            AND (deadline IS NULL OR deadline > (clock_timestamp() AT TIME ZONE 'UTC'))
            AND (max_participants_per_option IS NULL OR
              (SELECT count(*) FROM votes WHERE poll_id = ${pollId}
                AND option_id = ${entry.optionId} AND type = 'yes') < max_participants_per_option)
        ), removed AS (
          DELETE FROM votes WHERE participant_id = ${entry.participantId}
            AND option_id = ${entry.optionId} AND EXISTS (SELECT 1 FROM eligible)
        )
        INSERT INTO votes (id, poll_id, option_id, participant_id, type, created_at)
        SELECT ${randomUUID()}, ${pollId}, ${entry.optionId}, ${entry.participantId}, 'yes', clock_timestamp()
        FROM eligible RETURNING id
      `;
      if (awarded.length === 0) continue;
    }
    await tx.waitlistEntry.delete({ where: { id: entry.id } });
  }
}
