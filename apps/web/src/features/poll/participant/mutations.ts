import "server-only";

import type { Prisma, VoteType } from "@rallly/database";
import { prisma } from "@rallly/database";
import { recordPollActivities } from "@/features/activity/mutations";
import { MAX_PARTICIPANTS } from "@/features/poll/constants";
import {
  attachParticipantToInvite,
  findPendingPollInvite,
  findPollInviteForParticipant,
} from "@/features/poll/invite/mutations";
import { revalidatePollPages } from "@/features/poll/mutations";
import { generateAccessToken } from "@/features/poll/utils";
import type { SpaceTier } from "@/features/space/schema";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { promoteWaitlist } from "./waitlist/mutations";

type WriteRefusal =
  | "notFound"
  | "closed"
  | "full"
  | "tentativeVotesNotAllowed"
  | "optionFull"
  | "optionNotFull"
  | "alreadyConfirmed"
  | "duplicateOptions";

class WriteRefusedError extends Error {
  constructor(public readonly reason: WriteRefusal) {
    super(reason);
  }
}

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
  votes: { optionId?: string; type: VoteType }[],
  // The response being rewritten, whose own yes answers do not take a seat
  // from itself.
  participantId?: string,
) {
  const optionIds = votes.flatMap((vote) =>
    vote.optionId ? [vote.optionId] : [],
  );
  if (new Set(optionIds).size !== optionIds.length) {
    throw new WriteRefusedError("duplicateOptions");
  }
  await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;
  const [poll] = await tx.$queryRaw<
    {
      status: string;
      deleted: boolean;
      allow_tentative_votes: boolean;
      deadline: Date | null;
      max_participants_per_option: number | null;
      expired: boolean;
    }[]
  >`
    SELECT status, deleted, allow_tentative_votes, deadline,
      max_participants_per_option,
      (deadline IS NOT NULL AND deadline <= (clock_timestamp() AT TIME ZONE 'UTC')) AS expired
    FROM polls WHERE id = ${pollId}
  `;

  if (!poll || poll.deleted) {
    throw new WriteRefusedError("notFound");
  }

  // The voting window is the organizer's control, so it has to hold here
  // and not only in the client, which hides the form via
  // `canAddNewParticipant` and `canEditParticipant`.
  if (poll.status !== "open") {
    throw new WriteRefusedError("closed");
  }

  // The cron job closes expired polls only every so often, so the deadline
  // is enforced here too: a write after it is refused even while the poll
  // still reads as open.
  if (poll.expired) {
    throw new WriteRefusedError("closed");
  }

  if (poll.max_participants_per_option !== null) {
    await assertSeatsAvailable(tx, {
      pollId,
      participantId,
      max: poll.max_participants_per_option,
      votes,
    });
  }

  if (
    !poll.allow_tentative_votes &&
    votes.some((vote) => vote.type === "ifNeedBe")
  ) {
    throw new WriteRefusedError("tentativeVotesNotAllowed");
  }
  return poll;
}

/**
 * Refuses a "yes" on an option whose seats are taken. Only "yes" takes a
 * seat: "if need be" is tentative and "no" is a refusal. Counted under the
 * poll row lock, so two responses cannot both take the last seat. The
 * response being rewritten is left out of the count, so keeping a seat it
 * already holds always succeeds.
 */
async function assertSeatsAvailable(
  tx: Prisma.TransactionClient,
  {
    pollId,
    participantId,
    max,
    votes,
  }: {
    pollId: string;
    participantId?: string;
    max: number;
    votes: { optionId?: string; type: VoteType }[];
  },
) {
  const wanted = votes.flatMap((vote) =>
    vote.type === "yes" && vote.optionId ? [vote.optionId] : [],
  );

  if (wanted.length === 0) {
    return;
  }

  const taken = await tx.vote.groupBy({
    by: ["optionId"],
    where: {
      pollId,
      type: "yes",
      optionId: { in: wanted },
      ...(participantId && { participantId: { not: participantId } }),
    },
    _count: { _all: true },
  });

  if (taken.some((row) => row._count._all >= max)) {
    throw new WriteRefusedError("optionFull");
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
    throw new WriteRefusedError("notFound");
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

function refusal(error: unknown) {
  if (error instanceof WriteRefusedError) {
    return { ok: false as const, reason: error.reason };
  }
  throw error;
}

export type AddParticipantResult =
  | {
      ok: true;
      participant: {
        id: string;
        name: string;
        email: string | null;
        note: string | null;
      };
      poll: {
        id: string;
        userId: string | null;
        title: string;
        allowTentativeVotes: boolean;
        space: {
          id: string;
          tier: SpaceTier;
          showBranding: boolean;
          hideAttribution: boolean;
          primaryColor: string | null;
          image: string | null;
          selfManagedParticipantEmails: boolean;
        } | null;
      };
      editToken: string;
      viaInvite: boolean;
      totalResponses: number;
    }
  | { ok: false; reason: WriteRefusal };

export async function addParticipant({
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
}): Promise<AddParticipantResult> {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    select: {
      user: { select: { banned: true } },
      space: { select: { owner: { select: { banned: true } } } },
    },
  });

  // A poll whose creator or space owner was banned never accepts responses.
  if (!poll || poll.user?.banned || poll.space?.owner.banned) {
    return { ok: false, reason: "notFound" };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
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
        throw new WriteRefusedError("full");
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
    });

    revalidatePollPages();

    return { ok: true, ...result };
  } catch (error) {
    return refusal(error);
  }
}

export type EditParticipantResult =
  | { ok: true }
  | { ok: false; reason: WriteRefusal };

export async function updateParticipantVotes({
  participantId,
  pollId,
  actorUserId,
  votes,
}: {
  participantId: string;
  pollId: string;
  actorUserId: string | undefined;
  votes: { optionId: string; type: VoteType }[];
}): Promise<EditParticipantResult> {
  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenPoll(tx, pollId, votes, participantId);
      await assertParticipantInPoll(tx, participantId, pollId);

      const previousYes = await tx.vote.findMany({
        where: { participantId, type: "yes" },
        select: { optionId: true },
      });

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

      const yesIds = validVotes
        .filter((vote) => vote.type === "yes")
        .map((vote) => vote.optionId);
      if (yesIds.length) {
        await tx.waitlistEntry.deleteMany({
          where: { participantId, optionId: { in: yesIds } },
        });
      }
      const freed = previousYes
        .map((vote) => vote.optionId)
        .filter((id) => !yesIds.includes(id));
      if (freed.length) await promoteWaitlist(tx, pollId, freed);

      // Bump `updatedAt` so it reflects this vote change; the poll cleanup
      // job uses it to detect recent activity. An empty `data: {}` update is
      // a no-op for `@updatedAt`, so set it explicitly.
      const participant = await tx.participant.update({
        where: { id: participantId },
        data: { updatedAt: new Date() },
        select: { name: true },
      });
      const invite = await findPollInviteForParticipant(tx, { participantId });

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
    });
  } catch (error) {
    return refusal(error);
  }

  revalidatePollPages();

  return { ok: true };
}

export async function renameParticipant({
  participantId,
  pollId,
  actorUserId,
  name,
}: {
  participantId: string;
  pollId: string;
  actorUserId: string | undefined;
  name: string;
}): Promise<EditParticipantResult> {
  try {
    await prisma.$transaction(async (tx) => {
      await lockOpenPoll(tx, pollId, []);
      await assertParticipantInPoll(tx, participantId, pollId);

      await tx.participant.update({
        where: { id: participantId },
        data: { name },
        select: null,
      });
      const invite = await findPollInviteForParticipant(tx, { participantId });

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
    });
  } catch (error) {
    return refusal(error);
  }

  revalidatePollPages();

  return { ok: true };
}

export async function deleteParticipant({
  participantId,
  pollId,
  actorUserId,
}: {
  participantId: string;
  pollId: string;
  actorUserId: string | undefined;
}): Promise<EditParticipantResult> {
  try {
    await prisma.$transaction(async (tx) => {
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
        throw new WriteRefusedError("notFound");
      }

      // Hard delete: votes cascade, the invite's SetNull FK reverts it to
      // pending, and the response frees the token it took from that invite
      // so the next response through the same link can take it again. The
      // activity row above is the historical record.
      await tx.participant.delete({ where: { id: participantId } });

      const freed = snapshot.votes
        .filter((vote) => vote.type === "yes")
        .map((vote) => vote.optionId);
      if (freed.length) await promoteWaitlist(tx, pollId, freed);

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
    });
  } catch (error) {
    return refusal(error);
  }

  revalidatePollPages();

  return { ok: true };
}

export async function changeWaitlist({
  pollId,
  participantId,
  optionId,
  join,
}: {
  pollId: string;
  participantId: string;
  optionId: string;
  join: boolean;
}): Promise<EditParticipantResult> {
  try {
    await prisma.$transaction(async (tx) => {
      const poll = await lockOpenPoll(tx, pollId, []);
      await assertParticipantInPoll(tx, participantId, pollId);
      const option = await tx.option.findFirst({
        where: { id: optionId, pollId },
        select: { id: true },
      });
      if (!option) throw new WriteRefusedError("notFound");
      if (!join) {
        await tx.waitlistEntry.deleteMany({
          where: { participantId, optionId },
        });
        return;
      }
      const existing = await tx.waitlistEntry.findUnique({
        where: { participantId_optionId: { participantId, optionId } },
      });
      if (existing) return;
      if (
        await tx.vote.findFirst({
          where: { participantId, optionId, type: "yes" },
          select: { id: true },
        })
      ) {
        throw new WriteRefusedError("alreadyConfirmed");
      }
      const count = await tx.vote.count({
        where: { pollId, optionId, type: "yes" },
      });
      if (
        poll.max_participants_per_option === null ||
        count < poll.max_participants_per_option
      ) {
        throw new WriteRefusedError("optionNotFull");
      }
      const inserted = await tx.$queryRaw<{ id: bigint }[]>`
        INSERT INTO waitlist_entries (participant_id, option_id)
        SELECT ${participantId}, ${optionId} FROM polls
        WHERE id = ${pollId} AND status = 'open' AND deleted = false
          AND (deadline IS NULL OR deadline > (clock_timestamp() AT TIME ZONE 'UTC'))
        RETURNING id
      `;
      if (inserted.length === 0) throw new WriteRefusedError("closed");
    });
  } catch (error) {
    return refusal(error);
  }
  revalidatePollPages();
  return { ok: true };
}

/**
 * Records that someone asked for these responses' edit links, so the poll's
 * webhooks can tell a space that sends its own participant emails.
 */
export async function recordEditLinkRequests({
  pollId,
  participantIds,
}: {
  pollId: string;
  participantIds: string[];
}) {
  await prisma.$transaction(async (tx) => {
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
  });
}
