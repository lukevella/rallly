import "server-only";

import type { Prisma } from "@rallly/database";
import { Effect } from "effect";
import { fromPrisma, Transaction } from "@/lib/effect/db";
import type { PollActivityEvent } from "./schema";
import { pollActivitySchema } from "./schema";

export type PollActivityWrite = { pollId: string } & PollActivityEvent;

/**
 * Appends activity events to a poll's log. Requires the caller's transaction
 * because an event must commit atomically with the mutation it records:
 * activity cannot be backfilled, so a mutation committing without its event
 * is a permanent hole in the poll's history, and an event without its
 * mutation records something that never happened.
 *
 * The log is also the webhook outbox. Delivery is not triggered here: this
 * feature is below the webhook feature in the graph, so the mutation that
 * owns the transaction schedules the dispatch once it commits.
 */
export const recordPollActivities = Effect.fn("activity.recordPollActivities")(
  function* (activities: PollActivityWrite[]) {
    const tx = yield* Transaction;

    if (activities.length === 0) {
      return;
    }

    yield* fromPrisma(() =>
      tx.pollActivity.createMany({
        data: activities.map(({ pollId, ...event }) => {
          const parsed = pollActivitySchema.parse(event);
          return {
            pollId,
            type: parsed.type,
            userId: ("userId" in parsed ? parsed.userId : null) ?? null,
            participantId:
              "participantId" in parsed ? parsed.participantId : null,
            inviteId: "inviteId" in parsed ? parsed.inviteId : null,
            optionId: "optionId" in parsed ? parsed.optionId : null,
            payload: parsed.payload as Prisma.InputJsonObject,
          };
        }),
      }),
    );
  },
);
