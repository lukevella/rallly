import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { resolveSpaceTier } from "@/features/billing/utils";
import {
  findContactsSpace,
  hasContacts,
  listContactsByEmail,
  searchContacts,
} from "@/features/contact/data";
import {
  getContactGroupMembers,
  searchContactGroups,
} from "@/features/contact/group/data";
import { getInstancePolicy } from "@/features/instance-policy/data";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { FREE_EMAIL_INVITES_SINCE, INVITE_SUGGESTION_LIMIT } from "./constants";
import { rankEmails, toInviteeName, toInviteSuggestions } from "./email/utils";
import type { BallotSource, InviteSuggestions, PollInvitee } from "./types";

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
 * Invites a user had emailed in the last 24 hours, across all their polls,
 * plus those whose email is still being sent. The activity log records who
 * sent what: invite_sent is written once an email has gone out, and
 * invite_pending holds its place while the send is in flight, so concurrent
 * sends cannot all pass the cap. A failed send deletes its pending event, so
 * it does not count. Each sent event records whether it was emailed, so a
 * space switching to sending its own emails does not hand back quota already
 * spent.
 */
export async function countEmailInvitesSentToday({
  db = prisma,
  userId,
}: {
  db?: Prisma.TransactionClient;
  userId: string;
}) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return db.pollActivity.count({
    where: {
      userId,
      createdAt: { gte: since },
      OR: [
        { type: "invite_pending" },
        {
          type: "invite_sent",
          OR: [
            { payload: { path: ["emailed"], equals: true } },
            { payload: { path: ["emailed"], equals: Prisma.AnyNull } },
          ],
        },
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
 * Every response to the poll with its votes, newest first. Viewer
 * independent and free of contact details and tokens, so it can be cached
 * and shared across requests.
 */
export async function listBallotResponses({
  pollId,
}: {
  pollId: string;
}): Promise<BallotSource["responses"]> {
  const participants = await prisma.participant.findMany({
    where: { pollId },
    select: {
      id: true,
      name: true,
      userId: true,
      createdAt: true,
      votes: { select: { optionId: true, type: true } },
    },
    orderBy: [{ createdAt: "desc" }, { name: "desc" }],
  });

  return participants.map(({ votes, ...response }) => ({
    ...response,
    votes: Object.fromEntries(votes.map((vote) => [vote.optionId, vote.type])),
  }));
}

/**
 * The notes a viewer left on their own responses to the poll, by response id:
 * those their session user made and those their link names. Kept out of the
 * shared ballot read, since a note is only for its author and the organizer.
 */
export async function listOwnResponseNotes({
  pollId,
  userId,
  participantIds,
}: {
  pollId: string;
  userId: string | null;
  participantIds: string[];
}): Promise<Record<string, string>> {
  if (!userId && participantIds.length === 0) {
    return {};
  }
  const participants = await prisma.participant.findMany({
    where: {
      pollId,
      note: { not: null },
      OR: [
        ...(userId ? [{ userId }] : []),
        ...(participantIds.length > 0 ? [{ id: { in: participantIds } }] : []),
      ],
    },
    select: { id: true, note: true },
  });
  return Object.fromEntries(
    participants.flatMap(({ id, note }) => (note ? [[id, note]] : [])),
  );
}

/**
 * People invited to, or who left their email on, the other polls this user can
 * see in the poll's space, most recent first, and the space's contact groups.
 * Without a query, those already in this poll are left out; with one, contacts
 * it matches come after. Callers prove poll access before calling.
 */
export async function listInviteSuggestions({
  pollId,
  user,
  query,
}: {
  pollId: string;
  user: { id: string; email: string };
  /** Escaped for LIKE. Matches any part of a name or the address. */
  query?: string;
}): Promise<InviteSuggestions> {
  const [poll, { spacesAlwaysShared }] = await Promise.all([
    prisma.poll.findUnique({
      where: { id: pollId },
      select: {
        spaceId: true,
        space: { select: { shared: true } },
        invites: { where: { revokedAt: null }, select: { email: true } },
        participants: {
          where: { email: { not: null } },
          select: { email: true },
        },
      },
    }),
    getInstancePolicy(),
  ]);
  if (!poll) {
    return { people: [], groups: [], hasContacts: false };
  }

  const contactsSpace = poll.spaceId
    ? await findContactsSpace({ spaceId: poll.spaceId, userId: user.id })
    : null;

  // Members only see each other's polls, and so the people in them, in a
  // shared space. A poll outside any space is its creator's.
  const isShared = poll.space ? spacesAlwaysShared || poll.space.shared : false;
  const visiblePoll = {
    id: { not: pollId },
    spaceId: poll.spaceId,
    deleted: false,
    ...(isShared ? {} : { userId: user.id }),
  } satisfies Prisma.PollWhereInput;
  // Removed invites are often mistyped addresses.
  const visibleInvite = {
    revokedAt: null,
    poll: visiblePoll,
  } satisfies Prisma.PollInviteWhereInput;
  // Hosts often respond to their own polls. The null check is needed because
  // SQL's `<>` also drops rows without a user.
  const visibleParticipant = {
    poll: visiblePoll,
    AND: [{ OR: [{ userId: null }, { userId: { not: user.id } }] }],
  } satisfies Prisma.ParticipantWhereInput;

  const contains = { contains: query, mode: "insensitive" as const };
  const existing = [...poll.invites, ...poll.participants].flatMap(
    ({ email }) => email ?? [],
  );
  const [invited, responded, matchedContacts] = await Promise.all([
    prisma.pollInvite.groupBy({
      by: ["email"],
      where: {
        ...visibleInvite,
        ...(query
          ? {
              OR: [
                { email: contains },
                { name: contains },
                { participant: { name: contains } },
              ],
            }
          : { email: { notIn: existing } }),
      },
      _max: { createdAt: true },
      orderBy: [{ _max: { createdAt: "desc" } }, { email: "asc" }],
      take: INVITE_SUGGESTION_LIMIT,
    }),
    prisma.participant.groupBy({
      by: ["email"],
      where: {
        ...visibleParticipant,
        email: { not: null, ...(query ? {} : { notIn: existing }) },
        ...(query ? { OR: [{ email: contains }, { name: contains }] } : {}),
      },
      _max: { createdAt: true },
      orderBy: [{ _max: { createdAt: "desc" } }, { email: "asc" }],
      take: INVITE_SUGGESTION_LIMIT,
    }),
    contactsSpace && query
      ? searchContacts({
          spaceId: contactsSpace.id,
          query,
          limit: INVITE_SUGGESTION_LIMIT,
        })
      : [],
  ]);
  const pastEmails = rankEmails(
    [
      ...invited,
      // Also when they responded signed out.
      ...responded.filter(
        ({ email }) => email?.toLowerCase() !== user.email.toLowerCase(),
      ),
    ].flatMap(({ email, _max }) =>
      email && _max.createdAt ? [{ email, lastSeenAt: _max.createdAt }] : [],
    ),
  );
  const emails = [
    ...new Set([
      ...pastEmails,
      ...matchedContacts.map(({ email }) => email.toLowerCase()),
    ]),
  ].slice(0, INVITE_SUGGESTION_LIMIT);

  const [invites, participants, contacts, groups, canFindContacts] =
    await Promise.all([
      prisma.pollInvite.findMany({
        where: { ...visibleInvite, email: { in: emails } },
        select: {
          email: true,
          name: true,
          participant: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.participant.findMany({
        where: {
          ...visibleParticipant,
          email: { in: emails, mode: "insensitive" },
        },
        select: { email: true, name: true },
        orderBy: { createdAt: "desc" },
      }),
      contactsSpace
        ? listContactsByEmail({ spaceId: contactsSpace.id, emails })
        : [],
      contactsSpace
        ? searchContactGroups({ spaceId: contactsSpace.id, query })
        : [],
      contactsSpace ? hasContacts({ spaceId: contactsSpace.id }) : false,
    ]);
  return {
    people: toInviteSuggestions({ emails, contacts, invites, participants }),
    groups,
    hasContacts: canFindContacts,
  };
}

/**
 * Everyone in a contact group of the poll's space, or null when there is no
 * such group for this user. Callers prove poll access before calling.
 */
export async function listContactGroupInvitees({
  pollId,
  groupId,
  userId,
}: {
  pollId: string;
  groupId: string;
  userId: string;
}): Promise<PollInvitee[] | null> {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    select: { spaceId: true },
  });
  const space = poll?.spaceId
    ? await findContactsSpace({ spaceId: poll.spaceId, userId })
    : null;
  if (!space) {
    return null;
  }
  const members = await getContactGroupMembers({ spaceId: space.id, groupId });
  return (
    members?.map(({ email, name }) => ({
      email: email.toLowerCase(),
      name: toInviteeName(name),
    })) ?? null
  );
}
