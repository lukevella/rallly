import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { resolveSpaceTier } from "@/features/billing/utils";
import { getInstancePolicy } from "@/features/instance-policy/data";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { FREE_EMAIL_INVITES_SINCE, PAST_INVITEE_LIMIT } from "./constants";
import type { BallotSource, PollInvitee } from "./types";
import { toPastInvitees } from "./utils";

/**
 * What the owner has spent of their free email invites, across every free
 * space they have. Pooled by owner because spaces are free to create. Pro
 * spaces are unlimited, so theirs are left out.
 */
export async function getFreeEmailInviteUsageCount({
  db = prisma,
  ownerId,
}: {
  db?: Prisma.TransactionClient;
  ownerId: string;
}) {
  const { _sum } = await db.spaceUsage.aggregate({
    where: {
      resource: "email_invite",
      period: { gte: FREE_EMAIL_INVITES_SINCE },
      space: { ownerId, tier: "hobby" },
    },
    _sum: { count: true },
  });
  return _sum.count ?? 0;
}

/**
 * Invites a user had emailed in the last 24 hours, across all their polls.
 * The activity log records who sent what; a failed send deletes its event, so
 * it does not count. Each event records whether it was emailed, so a space
 * switching to sending its own emails does not hand back quota already spent.
 */
export async function countEmailInvitesSentToday({
  userId,
}: {
  userId: string;
}) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return prisma.pollActivity.count({
    where: {
      type: "invite_sent",
      userId,
      createdAt: { gte: since },
      OR: [
        { payload: { path: ["emailed"], equals: true } },
        { payload: { path: ["emailed"], equals: Prisma.AnyNull } },
      ],
    },
  });
}

/**
 * How many of these addresses an invite would go out to: not those who have
 * responded, through an invite or not, or whose invite is still live.
 */
export async function countUninvitedEmails({
  pollId,
  emails,
}: {
  pollId: string;
  emails: string[];
}) {
  const [participants, invites] = await Promise.all([
    prisma.participant.findMany({
      where: { pollId, email: { in: emails, mode: "insensitive" } },
      select: { email: true },
    }),
    prisma.pollInvite.findMany({
      where: {
        pollId,
        email: { in: emails },
        OR: [{ revokedAt: null }, { participantId: { not: null } }],
      },
      select: { email: true },
    }),
  ]);
  const taken = new Set(
    [...participants, ...invites].map(({ email }) => email?.toLowerCase()),
  );
  return emails.filter((email) => !taken.has(email.toLowerCase())).length;
}

/** The plan behind a poll's invites, for reporting. Callers prove poll access. */
export async function getPollSpaceTier({ pollId }: { pollId: string }) {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    select: { space: { select: { id: true, tier: true } } },
  });
  return poll?.space
    ? { spaceId: poll.space.id, tier: resolveSpaceTier(poll.space.tier) }
    : null;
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
      name: true,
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

/**
 * People invited to the other polls this user can see in the poll's space,
 * most recently invited first. Without a query, those already invited to this
 * poll are left out. Callers prove poll access before calling.
 */
export async function listPastInvitees({
  pollId,
  userId,
  query,
}: {
  pollId: string;
  userId: string;
  /** Escaped for LIKE. Matches any part of a name or the address. */
  query?: string;
}): Promise<PollInvitee[]> {
  const [poll, { spacesAlwaysShared }] = await Promise.all([
    prisma.poll.findUnique({
      where: { id: pollId },
      select: {
        spaceId: true,
        space: { select: { shared: true } },
        invites: { where: { revokedAt: null }, select: { email: true } },
      },
    }),
    getInstancePolicy(),
  ]);
  if (!poll) {
    return [];
  }

  // Members only see each other's polls, and so their invitees, in a shared
  // space. A poll outside any space is its creator's.
  const isShared = poll.space ? spacesAlwaysShared || poll.space.shared : false;
  const visible = {
    // Removed invites are often mistyped addresses.
    revokedAt: null,
    poll: {
      id: { not: pollId },
      spaceId: poll.spaceId,
      deleted: false,
      ...(isShared ? {} : { userId }),
    },
  } satisfies Prisma.PollInviteWhereInput;

  const contains = { contains: query, mode: "insensitive" as const };
  const people = await prisma.pollInvite.groupBy({
    by: ["email"],
    where: {
      ...visible,
      ...(query
        ? {
            OR: [
              { email: contains },
              { name: contains },
              { participant: { name: contains } },
            ],
          }
        : { email: { notIn: poll.invites.map(({ email }) => email) } }),
    },
    orderBy: [{ _max: { createdAt: "desc" } }, { email: "asc" }],
    take: PAST_INVITEE_LIMIT,
  });
  const emails = people.map(({ email }) => email);

  const invites = await prisma.pollInvite.findMany({
    where: { ...visible, email: { in: emails } },
    select: {
      email: true,
      name: true,
      participant: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return toPastInvitees({ emails, invites });
}
