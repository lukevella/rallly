import "server-only";

import type { VoteType } from "@rallly/database";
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
import { fromPrisma, Transaction, transaction } from "@/lib/effect/db";

type WriteRefusal = "notFound" | "closed" | "full" | "tentativeVotesNotAllowed";

/**
 * The poll or the response no longer accepts this write. The page that sent
 * it is stale, so the caller renders the reason. Failing with it inside a
 * transaction rolls the transaction back.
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
const lockOpenPoll = Effect.fnUntraced(function* (
  pollId: string,
  votes: { type: VoteType }[],
) {
  const tx = yield* Transaction;

  const [poll] = yield* fromPrisma(
    () => tx.$queryRaw<
      { status: string; deleted: boolean; allow_tentative_votes: boolean }[]
    >`
    SELECT status, deleted, allow_tentative_votes
    FROM polls WHERE id = ${pollId} FOR UPDATE
  `,
  );

  if (!poll || poll.deleted) {
    return yield* new ParticipantWriteRefusedError({ reason: "notFound" });
  }

  // The voting window is the organizer's control, so it has to hold here
  // and not only in the client, which hides the form via
  // `canAddNewParticipant` and `canEditParticipant`.
  if (poll.status !== "open") {
    return yield* new ParticipantWriteRefusedError({ reason: "closed" });
  }

  if (
    !poll.allow_tentative_votes &&
    votes.some((vote) => vote.type === "ifNeedBe")
  ) {
    return yield* new ParticipantWriteRefusedError({
      reason: "tentativeVotesNotAllowed",
    });
  }
});

/**
 * The response may have been deleted between the action's authorization and
 * this transaction. Every participant write takes the poll row lock first,
 * so a read under it is current for the rest of the transaction.
 */
const assertParticipantInPoll = Effect.fnUntraced(function* (
  participantId: string,
  pollId: string,
) {
  const tx = yield* Transaction;

  const participant = yield* fromPrisma(() =>
    tx.participant.findFirst({
      where: { id: participantId, pollId },
      select: { id: true },
    }),
  );

  if (!participant) {
    return yield* new ParticipantWriteRefusedError({ reason: "notFound" });
  }
});

const listValidOptionIds = Effect.fnUntraced(function* (pollId: string) {
  const tx = yield* Transaction;

  const options = yield* fromPrisma(() =>
    tx.option.findMany({
      where: { pollId },
      select: { id: true },
    }),
  );
  return new Set(options.map((option) => option.id));
});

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

    const result = yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        const validOptionIds = yield* listValidOptionIds(pollId);
        const validVotes = votes.filter(({ optionId }) =>
          validOptionIds.has(optionId),
        );

        yield* lockOpenPoll(pollId, validVotes);

        // Counted under the lock so two responses cannot both pass at the cap.
        const participantCount = yield* fromPrisma(() =>
          tx.participant.count({
            where: { pollId },
          }),
        );

        if (participantCount >= MAX_PARTICIPANTS) {
          return yield* new ParticipantWriteRefusedError({ reason: "full" });
        }

        // A response answering an emailed invite takes the invite's token, so
        // the link the invitee already holds names it.
        const invite = token
          ? yield* findPendingPollInvite({ pollId, token })
          : null;
        const editToken = invite?.token ?? generateAccessToken();

        const participant = yield* fromPrisma(() =>
          tx.participant.create({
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
          }),
        );

        yield* fromPrisma(() =>
          recordPollActivities(tx, [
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
          ]),
        );

        if (invite) {
          yield* attachParticipantToInvite({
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

    scheduleWebhookDispatch({ pollId });
    yield* revalidatePollPages();

    return result;
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    revalidatePollPages(),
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
    yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        yield* lockOpenPoll(pollId, votes);
        yield* assertParticipantInPoll(participantId, pollId);

        yield* fromPrisma(() =>
          tx.vote.deleteMany({ where: { participantId } }),
        );

        const validOptionIds = yield* listValidOptionIds(pollId);
        const validVotes = votes.filter(({ optionId }) =>
          validOptionIds.has(optionId),
        );

        yield* fromPrisma(() =>
          tx.vote.createMany({
            data: validVotes.map(({ optionId, type }) => ({
              optionId,
              type,
              pollId,
              participantId,
            })),
          }),
        );

        // Read here, after the poll lock: a time sampled before it could be
        // older than one an edit committed while this one waited, and would
        // move the response's activity backward.
        const updatedAt = new Date(yield* Clock.currentTimeMillis);
        // Bump `updatedAt` so it reflects this vote change; the poll cleanup
        // job uses it to detect recent activity. An empty `data: {}` update is
        // a no-op for `@updatedAt`, so set it explicitly.
        const participant = yield* fromPrisma(() =>
          tx.participant.update({
            where: { id: participantId },
            data: { updatedAt },
            select: { name: true },
          }),
        );
        const invite = yield* findPollInviteForParticipant({
          participantId,
        });

        yield* fromPrisma(() =>
          recordPollActivities(tx, [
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
          ]),
        );
      }),
    );

    scheduleWebhookDispatch({ pollId });
    yield* revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    revalidatePollPages(),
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
    yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        yield* lockOpenPoll(pollId, []);
        yield* assertParticipantInPoll(participantId, pollId);

        yield* fromPrisma(() =>
          tx.participant.update({
            where: { id: participantId },
            data: { name },
            select: null,
          }),
        );
        const invite = yield* findPollInviteForParticipant({
          participantId,
        });

        yield* fromPrisma(() =>
          recordPollActivities(tx, [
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
          ]),
        );
      }),
    );

    scheduleWebhookDispatch({ pollId });
    yield* revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    revalidatePollPages(),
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
    yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        yield* lockOpenPoll(pollId, []);

        // Snapshot before the delete: the activity payload is the historical
        // record of the removed response, so it carries the name and votes.
        const snapshot = yield* fromPrisma(() =>
          tx.participant.findFirst({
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
          }),
        );

        if (!snapshot) {
          return yield* new ParticipantWriteRefusedError({
            reason: "notFound",
          });
        }

        // Hard delete: votes cascade, the invite's SetNull FK reverts it to
        // pending, and the response frees the token it took from that invite
        // so the next response through the same link can take it again. The
        // activity row above is the historical record.
        yield* fromPrisma(() =>
          tx.participant.delete({ where: { id: participantId } }),
        );

        yield* fromPrisma(() =>
          recordPollActivities(tx, [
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
          ]),
        );
      }),
    );

    scheduleWebhookDispatch({ pollId });
    yield* revalidatePollPages();
  },
  // The page that sent a refused write is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("ParticipantWriteRefusedError", () =>
    revalidatePollPages(),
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
  yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      yield* fromPrisma(() =>
        recordPollActivities(
          tx,
          participantIds.map((participantId) => ({
            pollId,
            type: "edit_link_requested" as const,
            participantId,
            payload: {},
          })),
        ),
      );
    }),
  );

  scheduleWebhookDispatch({ pollId });
});
