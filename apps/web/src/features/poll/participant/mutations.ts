import "server-only";

import type { Prisma, VoteType } from "@rallly/database";
import { prisma } from "@rallly/database";
import { generateAccessToken } from "@rallly/utils/nanoid";
import { Clock, Data, Effect } from "effect";
import { recordPollActivities } from "@/features/activity/mutations";
import { MAX_PARTICIPANTS } from "@/features/poll/constants";
import {
  attachParticipantToInvite,
  findPendingPollInvite,
  findPollInviteForParticipant,
} from "@/features/poll/invite/mutations";
import { revalidatePollPages } from "@/features/poll/mutations";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { DatabaseError, fromPrisma } from "@/lib/effect/db";

type WriteRefusal = "notFound" | "closed" | "full" | "tentativeVotesNotAllowed";

/**
 * The poll or the response no longer accepts this write. The page that sent
 * it is stale, so the caller renders the reason. Thrown inside a transaction
 * callback to roll it back, and lifted back into the error channel by
 * `refusableTransaction`.
 */
export class ParticipantWriteRefusedError extends Data.TaggedError(
  "ParticipantWriteRefusedError",
)<{ reason: WriteRefusal }> {}

/**
 * Locks the poll row for the rest of the transaction and proves the poll
 * still accepts writes. The organizer's close, delete and settings
 * transitions update the same row, so under READ COMMITTED a check made
 * before the transaction could pass while one of them commits in between.
 * Bans live on the user rows and are checked by the caller before the
 * transaction: their writers do not take this lock, and a response that
 * lands during a ban is removed with the poll anyway.
 */
async function lockOpenPoll(
  tx: Prisma.TransactionClient,
  pollId: string,
  votes: { type: VoteType }[],
) {
  const [poll] = await tx.$queryRaw<
    { status: string; deleted: boolean; allow_tentative_votes: boolean }[]
  >`
    SELECT status, deleted, allow_tentative_votes
    FROM polls WHERE id = ${pollId} FOR UPDATE
  `;

  if (!poll || poll.deleted) {
    throw new ParticipantWriteRefusedError({ reason: "notFound" });
  }

  // The voting window is the organizer's control, so it has to hold here
  // and not only in the client, which hides the form via
  // `canAddNewParticipant` and `canEditParticipant`.
  if (poll.status !== "open") {
    throw new ParticipantWriteRefusedError({ reason: "closed" });
  }

  if (
    !poll.allow_tentative_votes &&
    votes.some((vote) => vote.type === "ifNeedBe")
  ) {
    throw new ParticipantWriteRefusedError({
      reason: "tentativeVotesNotAllowed",
    });
  }
}

/**
 * The response may have been deleted between the action's authorization and
 * this transaction. Every participant write takes the poll row lock first,
 * so a read under it is current for the rest of the transaction.
 */
async function assertParticipantInPoll(
  tx: Prisma.TransactionClient,
  participantId: string,
  pollId: string,
) {
  const participant = await tx.participant.findFirst({
    where: { id: participantId, pollId },
    select: { id: true },
  });

  if (!participant) {
    throw new ParticipantWriteRefusedError({ reason: "notFound" });
  }
}

async function listValidOptionIds(
  tx: Prisma.TransactionClient,
  pollId: string,
) {
  const options = await tx.option.findMany({
    where: { pollId },
    select: { id: true },
  });
  return new Set(options.map((option) => option.id));
}

/**
 * Runs an interactive transaction whose callback may throw a refusal to roll
 * back. The refusal stays typed; anything else is the driver's error.
 */
function refusableTransaction<A>(thunk: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: thunk,
    catch: (cause) =>
      cause instanceof ParticipantWriteRefusedError
        ? cause
        : new DatabaseError({ cause }),
  });
}

export const addParticipant = Effect.fn("poll.participant.addParticipant")(
  function* ({
    pollId,
    userId,
    locale,
    name,
    email,
    note,
    timeZone,
    token,
    votes,
  }: {
    pollId: string;
    userId: string;
    locale: string;
    name: string;
    email?: string;
    note?: string;
    timeZone?: string;
    token?: string;
    votes: { optionId: string; type: VoteType }[];
  }) {
    const poll = yield* fromPrisma(() =>
      prisma.poll.findUnique({
        where: { id: pollId },
        select: {
          user: { select: { banned: true } },
          space: { select: { owner: { select: { banned: true } } } },
        },
      }),
    );

    // A poll whose creator or space owner was banned never accepts responses.
    if (!poll || poll.user?.banned || poll.space?.owner.banned) {
      return yield* new ParticipantWriteRefusedError({ reason: "notFound" });
    }

    const result = yield* refusableTransaction(() =>
      prisma.$transaction(async (tx) => {
        const validOptionIds = await listValidOptionIds(tx, pollId);
        const validVotes = votes.filter(({ optionId }) =>
          validOptionIds.has(optionId),
        );

        await lockOpenPoll(tx, pollId, validVotes);

        // Counted under the lock so two responses cannot both pass at the cap.
        const participantCount = await tx.participant.count({
          where: { pollId },
        });

        if (participantCount >= MAX_PARTICIPANTS) {
          throw new ParticipantWriteRefusedError({ reason: "full" });
        }

        // A response answering an emailed invite takes the invite's token, so
        // the link the invitee already holds names it.
        const invite = token
          ? await findPendingPollInvite(tx, { pollId, token })
          : null;
        const editToken = invite?.token ?? generateAccessToken();

        const participant = await tx.participant.create({
          data: {
            pollId,
            name,
            email,
            note,
            timeZone,
            token: editToken,
            userId,
            locale,
            votes: {
              createMany: {
                data: validVotes.map(({ optionId, type }) => ({
                  pollId,
                  optionId,
                  type,
                })),
              },
            },
          },
          select: {
            id: true,
            name: true,
            email: true,
            note: true,
            poll: {
              select: {
                id: true,
                userId: true,
                title: true,
                allowTentativeVotes: true,
                space: {
                  select: {
                    id: true,
                    tier: true,
                    showBranding: true,
                    hideAttribution: true,
                    primaryColor: true,
                    image: true,
                    selfManagedParticipantEmails: true,
                  },
                },
              },
            },
          },
        });

        await recordPollActivities(tx, [
          {
            pollId,
            type: "response_created",
            userId,
            participantId: participant.id,
            ...(invite && { inviteId: invite.id }),
            payload: {
              name: participant.name,
              ...(participant.note && { note: participant.note }),
              ...(invite && { inviteEmail: invite.email }),
            },
          },
        ]);
        scheduleWebhookDispatch({ pollId: pollId });

        if (invite) {
          await attachParticipantToInvite(tx, {
            inviteId: invite.id,
            participantId: participant.id,
          });
        }

        const { poll, ...participantFields } = participant;

        return {
          participant: participantFields,
          poll,
          editToken,
          viaInvite: invite !== null,
          totalResponses: participantCount + 1,
        };
      }),
    );

    revalidatePollPages();

    return result;
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    Effect.sync(revalidatePollPages),
  ),
);

export const updateParticipantVotes = Effect.fn(
  "poll.participant.updateParticipantVotes",
)(
  function* ({
    participantId,
    pollId,
    actorUserId,
    votes,
  }: {
    participantId: string;
    pollId: string;
    actorUserId: string | undefined;
    votes: { optionId: string; type: VoteType }[];
  }) {
    // Read inside the transaction, after the poll lock: a time sampled
    // before it could be older than one an edit committed while this one
    // waited, and would move the response's activity backward.
    const clock = yield* Clock.Clock;

    yield* refusableTransaction(() =>
      prisma.$transaction(async (tx) => {
        await lockOpenPoll(tx, pollId, votes);
        await assertParticipantInPoll(tx, participantId, pollId);

        await tx.vote.deleteMany({ where: { participantId } });

        const validOptionIds = await listValidOptionIds(tx, pollId);
        const validVotes = votes.filter(({ optionId }) =>
          validOptionIds.has(optionId),
        );

        await tx.vote.createMany({
          data: validVotes.map(({ optionId, type }) => ({
            optionId,
            type,
            pollId,
            participantId,
          })),
        });

        // Bump `updatedAt` so it reflects this vote change; the poll cleanup
        // job uses it to detect recent activity. An empty `data: {}` update is
        // a no-op for `@updatedAt`, so set it explicitly.
        const participant = await tx.participant.update({
          where: { id: participantId },
          data: { updatedAt: new Date(clock.currentTimeMillisUnsafe()) },
          select: { name: true },
        });
        const invite = await findPollInviteForParticipant(tx, {
          participantId,
        });

        await recordPollActivities(tx, [
          {
            pollId,
            type: "response_updated",
            userId: actorUserId,
            participantId,
            ...(invite && { inviteId: invite.id }),
            payload: {
              name: participant.name,
              ...(invite && { inviteEmail: invite.email }),
            },
          },
        ]);
        scheduleWebhookDispatch({ pollId: pollId });
      }),
    );

    revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    Effect.sync(revalidatePollPages),
  ),
);

export const renameParticipant = Effect.fn(
  "poll.participant.renameParticipant",
)(
  function* ({
    participantId,
    pollId,
    actorUserId,
    name,
  }: {
    participantId: string;
    pollId: string;
    actorUserId: string | undefined;
    name: string;
  }) {
    yield* refusableTransaction(() =>
      prisma.$transaction(async (tx) => {
        await lockOpenPoll(tx, pollId, []);
        await assertParticipantInPoll(tx, participantId, pollId);

        await tx.participant.update({
          where: { id: participantId },
          data: { name },
          select: null,
        });
        const invite = await findPollInviteForParticipant(tx, {
          participantId,
        });

        await recordPollActivities(tx, [
          {
            pollId,
            type: "response_updated",
            userId: actorUserId,
            participantId,
            ...(invite && { inviteId: invite.id }),
            payload: {
              name,
              ...(invite && { inviteEmail: invite.email }),
            },
          },
        ]);
        scheduleWebhookDispatch({ pollId: pollId });
      }),
    );

    revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    Effect.sync(revalidatePollPages),
  ),
);

export const deleteParticipant = Effect.fn(
  "poll.participant.deleteParticipant",
)(
  function* ({
    participantId,
    pollId,
    actorUserId,
  }: {
    participantId: string;
    pollId: string;
    actorUserId: string | undefined;
  }) {
    yield* refusableTransaction(() =>
      prisma.$transaction(async (tx) => {
        await lockOpenPoll(tx, pollId, []);

        // Snapshot before the delete: the activity payload is the historical
        // record of the removed response, so it carries the name and votes.
        const snapshot = await tx.participant.findFirst({
          where: { id: participantId, pollId },
          select: {
            name: true,
            votes: {
              select: {
                optionId: true,
                type: true,
                option: { select: { startTime: true, duration: true } },
              },
            },
          },
        });

        if (!snapshot) {
          throw new ParticipantWriteRefusedError({ reason: "notFound" });
        }

        // Hard delete: votes cascade, the invite's SetNull FK reverts it to
        // pending, and the response frees the token it took from that invite
        // so the next response through the same link can take it again. The
        // activity row above is the historical record.
        await tx.participant.delete({ where: { id: participantId } });

        await recordPollActivities(tx, [
          {
            pollId,
            type: "response_deleted",
            userId: actorUserId,
            participantId,
            payload: {
              name: snapshot.name,
              votes: snapshot.votes.map((vote) => ({
                optionId: vote.optionId,
                start: vote.option.startTime.toISOString(),
                duration: vote.option.duration,
                type: vote.type,
              })),
            },
          },
        ]);
        scheduleWebhookDispatch({ pollId: pollId });
      }),
    );

    revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    Effect.sync(revalidatePollPages),
  ),
);

/**
 * Records that someone asked for these responses' edit links, so the poll's
 * webhooks can tell a space that sends its own participant emails.
 */
export const recordEditLinkRequests = Effect.fn(
  "poll.participant.recordEditLinkRequests",
)(function* ({
  pollId,
  participantIds,
}: {
  pollId: string;
  participantIds: string[];
}) {
  yield* fromPrisma(() =>
    prisma.$transaction(async (tx) => {
      await recordPollActivities(
        tx,
        participantIds.map((participantId) => ({
          pollId,
          type: "edit_link_requested" as const,
          participantId,
          payload: {},
        })),
      );
      scheduleWebhookDispatch({ pollId });
    }),
  );
});
