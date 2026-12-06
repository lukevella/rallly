import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { BallotSource, PollInvitee } from "./types";

/** How many email invites the space has spent in the given UTC month. */
export async function getEmailInviteUsageCount({
  spaceId,
  period,
}: {
  spaceId: AuthorizedSpaceId;
  period: Date;
}) {
  const usage = await prisma.spaceUsage.findUnique({
    where: {
      spaceId_resource_period: { spaceId, resource: "email_invite", period },
    },
    select: { count: true },
  });
  return usage?.count ?? 0;
}

/**
 * Non revoked invites for a poll, newest first. Revoked rows are kept in the
 * table so their tokens still resolve, but they have no UI surface here.
 * Callers prove poll access before calling.
 */
export async function listPollInvites({ pollId }: { pollId: string }) {
  return prisma.pollInvite.findMany({
    where: { pollId, revokedAt: null },
    select: {
      id: true,
      email: true,
      token: true,
      openedAt: true,
      participantId: true,
      createdAt: true,
      participant: { select: { name: true, createdAt: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * The API's read of a poll's non revoked invites, oldest first. Null when the
 * poll does not exist in the space.
 */
export async function getPollInvites({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
}) {
  const poll = await prisma.poll.findFirst({
    where: { id: pollId, spaceId, deleted: false },
    select: {
      id: true,
      invites: {
        where: { revokedAt: null },
        select: {
          id: true,
          email: true,
          name: true,
          token: true,
          openedAt: true,
          participantId: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!poll) {
    return null;
  }

  return { pollId: poll.id, invites: poll.invites };
}

/**
 * The invitee a link's token names, while their invite can still be answered:
 * the same condition under which a response claims the invite.
 */
export async function getPendingPollInvitee({
  pollId,
  token,
}: {
  pollId: string;
  token: string;
}): Promise<PollInvitee | null> {
  const invite = await prisma.pollInvite.findFirst({
    where: { pollId, token, participantId: null, revokedAt: null },
    select: { email: true, name: true },
  });

  return invite;
}

/**
 * The poll as every viewer's ballot starts: settings, options and each
 * response's votes. Deliberately viewer independent and free of contact
 * details and tokens, so it can be cached and shared across requests.
 */
export async function getBallotSource({
  pollId,
}: {
  pollId: string;
}): Promise<BallotSource | null> {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    select: {
      id: true,
      status: true,
      displayTimeZone: true,
      floating: true,
      hideParticipants: true,
      hideScores: true,
      allowTentativeVotes: true,
      requireParticipantEmail: true,
      deleted: true,
      options: {
        select: { id: true, startTime: true, duration: true },
        orderBy: { startTime: "asc" },
      },
      participants: {
        select: {
          id: true,
          name: true,
          userId: true,
          createdAt: true,
          votes: { select: { optionId: true, type: true } },
        },
        orderBy: [{ createdAt: "desc" }, { name: "desc" }],
      },
    },
  });

  if (!poll || poll.deleted) {
    return null;
  }

  return {
    pollId: poll.id,
    status: poll.status,
    displayTimeZone: poll.displayTimeZone,
    floating: poll.floating,
    hideParticipants: poll.hideParticipants,
    hideScores: poll.hideScores,
    allowTentativeVotes: poll.allowTentativeVotes,
    requireParticipantEmail: poll.requireParticipantEmail,
    options: poll.options,
    responses: poll.participants.map(({ votes, ...response }) => ({
      ...response,
      votes: Object.fromEntries(
        votes.map((vote) => [vote.optionId, vote.type]),
      ),
    })),
  };
}
