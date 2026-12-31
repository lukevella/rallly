import "server-only";

import type { PollStatus, Prisma, VoteType } from "@rallly/database";
import { prisma } from "@rallly/database";
import { shareUrl } from "@rallly/utils/absolute-url";
import { sendsParticipantEmail } from "@/emails/participants";
import {
  parseConferencing,
  parsePollConferencing,
} from "@/features/conferencing/data";
import { getConferencingUri } from "@/features/conferencing/utils";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { VOTE_TYPES } from "@/features/poll/constants";
import type {
  PollComment,
  PollDetails,
  PollUnavailableReason,
} from "@/features/poll/types";
import {
  getResultsVisibility,
  resolveHideParticipants,
} from "@/features/poll/utils";
import { UNASSIGNED_MEMBER } from "@/features/space/member/constants";
import { effectiveSpaceMemberWhere } from "@/features/space/member/utils";
import type {
  AuthorizedSpaceId,
  SpaceContentScope,
} from "@/features/space/types";
import {
  isSpaceAttributionHidden,
  isSpaceBrandingActive,
} from "@/features/space/utils";
import { escapeLikePattern } from "@/lib/utils/escape-like-pattern";

/** The polls a member can manage, before any filter of the list. */
export function managedPollsWhere(scope: SpaceContentScope) {
  return {
    spaceId: scope.spaceId,
    ...(scope.createdBy &&
      (scope.managesUnassigned
        ? { OR: [{ userId: scope.createdBy }, { userId: null }] }
        : { userId: scope.createdBy })),
  } satisfies Prisma.PollWhereInput;
}

export async function getPoll({
  pollId,
  scope,
}: {
  pollId: string;
  scope: SpaceContentScope;
}) {
  return prisma.poll.findFirst({
    where: {
      ...managedPollsWhere(scope),
      id: pollId,
      deleted: false,
    },
    select: {
      id: true,
      title: true,
      status: true,
      timeZone: true,
    },
  });
}

export async function getPollResults({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
}) {
  // Run poll query and vote aggregation in parallel
  const [poll, voteCounts] = await Promise.all([
    prisma.poll.findFirst({
      where: {
        id: pollId,
        spaceId,
        deleted: false,
      },
      select: {
        id: true,
        kind: true,
        status: true,
        options: {
          select: {
            id: true,
            startTime: true,
            duration: true,
          },
          orderBy: {
            startTime: "asc",
          },
        },
        _count: {
          select: {
            participants: true,
          },
        },
      },
    }),
    prisma.vote.groupBy({
      by: ["optionId", "type"],
      where: {
        pollId,
      },
      _count: true,
    }),
  ]);

  if (!poll) {
    return null;
  }

  const countsByOption = new Map<string, Partial<Record<VoteType, number>>>();

  for (const row of voteCounts) {
    let counts = countsByOption.get(row.optionId);
    if (!counts) {
      counts = {};
      countsByOption.set(row.optionId, counts);
    }
    counts[row.type] = row._count;
  }

  // Ranking: total availability (yes + ifNeedBe) is primary, yes votes break
  // ties. The formula is internal; the API documents score as opaque.
  const optionResults = poll.options.map((option) => {
    const counts = countsByOption.get(option.id) ?? {};
    // Dense: every vote type is present, in display order, zero included.
    const votes = VOTE_TYPES.map((type) => ({
      type,
      count: counts[type] ?? 0,
    }));
    const score =
      ((counts.yes ?? 0) + (counts.ifNeedBe ?? 0)) * 1000 + (counts.yes ?? 0);

    return {
      id: option.id,
      startTime: option.startTime,
      duration: option.duration,
      votes,
      score,
    };
  });

  // Find the high score
  const highScore = Math.max(...optionResults.map((o) => o.score), 0);

  // Add isTopChoice flag
  const options = optionResults.map((option) => ({
    ...option,
    isTopChoice: option.score === highScore && option.score > 0,
  }));

  return {
    pollId: poll.id,
    kind: poll.kind,
    status: poll.status,
    participantCount: poll._count.participants,
    options,
    highScore,
  };
}

/**
 * Every participant in response order (oldest first).
 */
// Votes with their option's time, for the availability conversion.
const apiParticipantSelect = {
  id: true,
  name: true,
  email: true,
  createdAt: true,
  token: true,
  votes: {
    select: {
      type: true,
      option: { select: { startTime: true, duration: true } },
    },
  },
} satisfies Prisma.ParticipantSelect;

export async function getPollParticipants({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
}) {
  const poll = await prisma.poll.findFirst({
    where: {
      id: pollId,
      spaceId,
      deleted: false,
    },
    select: {
      id: true,
      kind: true,
      participants: {
        select: apiParticipantSelect,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!poll) {
    return null;
  }

  return {
    pollId: poll.id,
    kind: poll.kind,
    participants: poll.participants,
  };
}

/**
 * One participant of a poll. Distinguishes a missing poll from a missing
 * participant so the API can say which, and never returns a participant
 * from another poll: the participant filter is nested under the poll's own
 * scope check.
 */
export async function getPollParticipant({
  pollId,
  participantId,
  spaceId,
}: {
  pollId: string;
  participantId: string;
  spaceId: AuthorizedSpaceId;
}) {
  const poll = await prisma.poll.findFirst({
    where: {
      id: pollId,
      spaceId,
      deleted: false,
    },
    select: {
      id: true,
      kind: true,
      participants: {
        where: { id: participantId },
        select: apiParticipantSelect,
      },
    },
  });

  if (!poll) {
    return { poll: null, participant: null };
  }

  return {
    poll: { id: poll.id, kind: poll.kind },
    participant: poll.participants[0] ?? null,
  };
}

export async function listPolls({
  spaceId,
  status,
  cursor,
  limit,
}: {
  spaceId: AuthorizedSpaceId;
  status?: PollStatus;
  cursor?: string;
  limit: number;
}) {
  // Fetch one extra row to determine whether there is a next page
  const polls = await prisma.poll.findMany({
    where: {
      spaceId,
      deleted: false,
      ...(status && { status }),
    },
    select: {
      id: true,
      title: true,
      description: true,
      location: true,
      conferencing: true,
      timeZone: true,
      displayTimeZone: true,
      floating: true,
      status: true,
      kind: true,
      createdAt: true,
      updatedAt: true,
      requireParticipantEmail: true,
      hideParticipants: true,
      hideScores: true,
      resultsVisibility: true,
      disableComments: true,
      allowTentativeVotes: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
      options: {
        select: {
          id: true,
          startTime: true,
          duration: true,
        },
        orderBy: {
          startTime: "asc",
        },
      },
      _count: {
        select: {
          participants: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });

  const hasMore = polls.length > limit;
  const page = hasMore ? polls.slice(0, limit) : polls;

  return {
    polls: page.map(({ _count, conferencing, ...poll }) => ({
      ...poll,
      conferencing: parsePollConferencing(conferencing, { pollId: poll.id }),
      participantCount: _count.participants,
    })),
    nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
  };
}

type PollFilters = {
  status?: PollStatus;
  page?: number;
  pageSize?: number;
  q?: string;
  member?: string;
  scope: SpaceContentScope;
};

/**
 * The polls the list's filters match. Shared with bulk delete, so "select
 * all" deletes exactly what the list shows.
 */
export function pollsWhere({
  status,
  q,
  member,
  scope,
}: Pick<PollFilters, "status" | "q" | "member" | "scope">) {
  const isUnassigned = member === UNASSIGNED_MEMBER;
  // The scope restriction and the member filter both apply: a restricted
  // member asking for someone else's polls gets an empty result.
  const creators = [
    ...(scope.createdBy && !(isUnassigned && scope.managesUnassigned)
      ? [{ userId: scope.createdBy }]
      : []),
    ...(member ? [{ userId: isUnassigned ? null : member }] : []),
  ];

  return {
    spaceId: scope.spaceId,
    deletedAt: null,
    ...(status && { status }),
    ...(q && { title: { contains: q, mode: "insensitive" } }),
    ...(creators.length > 0 && { AND: creators }),
  } satisfies Prisma.PollWhereInput;
}

export const getPolls = async ({
  status,
  q,
  member,
  page = 1,
  pageSize = 20,
  scope,
}: PollFilters) => {
  const where = pollsWhere({ status, q, member, scope });
  // Taken before the count, so a poll the count missed is never older.
  const asOf = new Date();

  // Get total count and paginated polls in a transaction
  const [totalCount, polls] = await prisma.$transaction([
    prisma.poll.count({ where }),
    prisma.poll.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        closedReason: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const pollIds = polls.map((poll) => poll.id);
  // Counted per page: a relation _count compiles to a GROUP BY over the
  // whole participants table, joined after the fact
  const participantCounts = await prisma.participant.groupBy({
    by: ["pollId"],
    where: { pollId: { in: pollIds } },
    _count: { _all: true },
  });
  const participantCountByPollId = new Map(
    participantCounts.map((row) => [row.pollId, row._count._all]),
  );

  const transformedPolls = polls.map((poll) => {
    return {
      id: poll.id,
      title: poll.title,
      status: poll.status,
      closedReason: poll.closedReason,
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt,
      user: poll.user
        ? {
            id: poll.user.id,
            name: poll.user.name,
            image: poll.user.image,
          }
        : null,
      participantCount: participantCountByPollId.get(poll.id) ?? 0,
    };
  });

  const totalPages = Math.ceil(totalCount / pageSize);
  const hasNextPage = page < totalPages;

  return {
    polls: transformedPolls,
    total: totalCount,
    /** When the list was read. */
    asOf,
    totalPages,
    hasNextPage,
    currentPage: page,
  };
};

export async function hasUnassignedPolls({
  spaceId,
}: {
  spaceId: AuthorizedSpaceId;
}) {
  const poll = await prisma.poll.findFirst({
    where: { spaceId, userId: null, deletedAt: null },
    select: { id: true },
  });
  return poll !== null;
}

export const getPollStatusCounts = async ({
  scope,
}: {
  scope: SpaceContentScope;
}) => {
  const res = await prisma.poll.groupBy({
    by: ["status"],
    where: {
      spaceId: scope.spaceId,
      ...(scope.createdBy && { userId: scope.createdBy }),
      deletedAt: null,
    },
    _count: {
      status: true,
    },
  });

  const counts: Record<PollStatus, number> = {
    open: 0,
    closed: 0,
    scheduled: 0,
    canceled: 0,
  };

  for (const { status, _count } of res) {
    counts[status] = _count.status;
  }

  return counts;
};

// Open polls only: a small set, so the newest row comes from a few short
// (poll_id, created_at) index ranges instead of the space's whole history.
export const getLastOpenPollActivityAt = async ({
  scope,
}: {
  scope: SpaceContentScope;
}) => {
  const activity = await prisma.pollActivity.findFirst({
    where: {
      poll: {
        spaceId: scope.spaceId,
        ...(scope.createdBy && { userId: scope.createdBy }),
        status: "open",
        deletedAt: null,
      },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  return activity?.createdAt ?? null;
};

export async function canUserManagePoll(
  user: {
    id: string;
    isGuest: boolean;
  },
  poll: {
    userId?: string | null;
    spaceId?: string | null;
    deleted?: boolean;
  },
) {
  if (poll.deleted) {
    // A deleted poll cannot be managed by anyone
    return false;
  }

  const isCreator = Boolean(poll.userId) && poll.userId === user.id;

  if (!poll.spaceId) {
    // A poll outside any space (legacy, guest) is its creator's.
    return isCreator;
  }

  // A poll in a space is the space's: only effective members manage it. The
  // creator is no exception, so they lose it with their membership, whether
  // removed or locked out by a downgrade.
  const membership = await prisma.spaceMember.findFirst({
    where: {
      spaceId: poll.spaceId,
      ...effectiveSpaceMemberWhere({ userId: user.id }),
    },
    select: {
      role: true,
      space: { select: { shared: true } },
    },
  });

  if (!membership) {
    return false;
  }

  if (isCreator) {
    return true;
  }

  if (!poll.userId && membership.role === "ADMIN") {
    // Nobody is assigned to it, so an admin decides what happens to it.
    return true;
  }

  // Members manage each other's polls only in a shared space. Uniform
  // across roles: admins are members here too.
  const { spacesAlwaysShared } = await getInstancePolicy();

  return spacesAlwaysShared || membership.space.shared;
}

// Same rule as canUserManagePoll, expressed as a query.
const pollAdminWhere = ({
  pollId,
  userId,
  spacesAlwaysShared,
}: {
  pollId: string;
  userId: string;
  spacesAlwaysShared: boolean;
}) =>
  ({
    id: pollId,
    deleted: false,
    OR: [
      // A poll outside any space (legacy, guest) is its creator's.
      { spaceId: null, userId },
      // A poll in a space is the space's: only effective members manage
      // it, the creator included. Members reach each other's polls only
      // in a shared space. Uniform across roles: admins are members here
      // too.
      {
        space: { members: { some: effectiveSpaceMemberWhere({ userId }) } },
        OR: [
          { userId },
          // Nobody is assigned to it, so an admin decides what happens to it.
          {
            userId: null,
            space: { members: { some: { userId, role: "ADMIN" } } },
          },
          // The row is not coerced the way the DTO is, so the policy has
          // to override it here
          { space: spacesAlwaysShared ? {} : { shared: true } },
        ],
      },
    ],
  }) satisfies Prisma.PollWhereInput;

export const hasPollAdminAccess = async (pollId: string, userId: string) => {
  const { spacesAlwaysShared } = await getInstancePolicy();

  const poll = await prisma.poll.findFirst({
    where: pollAdminWhere({ pollId, userId, spacesAlwaysShared }),
    select: {
      id: true,
    },
  });

  return poll !== null;
};

export async function getParticipant({
  participantId,
}: {
  participantId: string;
}) {
  return prisma.participant.findFirst({
    where: { id: participantId },
    select: {
      id: true,
      name: true,
      email: true,
      pollId: true,
      userId: true,
      poll: { select: { status: true, deleted: true, spaceId: true } },
    },
  });
}

/**
 * The responses on an open poll left under an email address, for emailing
 * their edit links back to it. Null when the poll takes no edits. The match
 * ignores case: the column is plain text, stored as typed.
 */
export async function getResponsesByEmail({
  pollId,
  email,
}: {
  pollId: string;
  email: string;
}) {
  return prisma.poll.findFirst({
    where: { id: pollId, status: "open", deleted: false },
    select: {
      id: true,
      userId: true,
      title: true,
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
      participants: {
        where: {
          email: {
            equals: escapeLikePattern(email.trim()),
            mode: "insensitive",
          },
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, token: true },
      },
    },
  });
}

/** The response an emailed link may edit: a token names exactly one row. */
export async function listParticipantIdsByToken({
  pollId,
  token,
}: {
  pollId: string;
  token: string;
}) {
  const participant = await prisma.participant.findFirst({
    where: { pollId, token },
    select: { id: true },
  });
  return participant ? [participant.id] : [];
}

export async function getPollWithOptions({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
}) {
  const poll = await prisma.poll.findFirst({
    where: {
      id: pollId,
      spaceId,
      deleted: false,
    },
    select: {
      id: true,
      title: true,
      description: true,
      location: true,
      conferencing: true,
      timeZone: true,
      displayTimeZone: true,
      floating: true,
      status: true,
      kind: true,
      createdAt: true,
      updatedAt: true,
      requireParticipantEmail: true,
      hideParticipants: true,
      hideScores: true,
      resultsVisibility: true,
      disableComments: true,
      allowTentativeVotes: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
      options: {
        select: {
          id: true,
          startTime: true,
          duration: true,
        },
        orderBy: {
          startTime: "asc",
        },
      },
      _count: {
        select: {
          participants: true,
        },
      },
    },
  });

  if (!poll) {
    return null;
  }

  const { _count, conferencing, ...rest } = poll;
  return {
    ...rest,
    conferencing: parsePollConferencing(conferencing, { pollId: poll.id }),
    participantCount: _count.participants,
  };
}

/**
 * A poll's availability and its details, from one read of the row. Null for
 * a missing poll.
 *
 * Availability says whether the poll can be served at all, and why not. A
 * poll that exists but must not be shown gets its own page instead of a 404:
 * the viewer of a banned creator's poll is usually a scam target and needs
 * to be told so, and a deleted poll's viewer deserves better than "page not
 * found". The space owner counts as a creator too: an API key holder can
 * organize polls under any member, and banning the payer must take every
 * link in the space down with it.
 *
 * Details are the poll as both the invite page and the admin page show it,
 * and null whenever the poll is unavailable, for everyone including its
 * owner, so nothing about it travels further than its title and author.
 */
export async function getPollWithAvailability({
  pollId,
}: {
  pollId: string;
}): Promise<{
  availability: {
    id: string;
    title: string;
    authorName: string;
    unavailable: PollUnavailableReason | null;
  };
  details: PollDetails | null;
  /**
   * What it takes to claim a guest poll: the recovery email its guest gave
   * and whether a guest still owns it. Null when the poll is deleted. The
   * email stays on the server: callers compare it, never return it.
   */
  guestClaim: { recoveryEmail: string | null; ownerIsGuest: boolean } | null;
  /** Whether Rallly invites participants to the event the poll books. */
  sendsEventInvites: boolean;
} | null> {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    select: {
      id: true,
      timeZone: true,
      displayTimeZone: true,
      floating: true,
      title: true,
      location: true,
      conferencing: true,
      description: true,
      createdAt: true,
      status: true,
      closedReason: true,
      hideParticipants: true,
      disableComments: true,
      allowTentativeVotes: true,
      hideScores: true,
      resultsVisibility: true,
      requireParticipantEmail: true,
      muted: true,
      userId: true,
      spaceId: true,
      deleted: true,
      recoveryEmail: true,
      options: {
        select: { id: true, startTime: true, duration: true },
        orderBy: { startTime: "asc" },
      },
      user: {
        select: {
          id: true,
          name: true,
          image: true,
          banned: true,
          isAnonymous: true,
        },
      },
      space: {
        select: {
          name: true,
          image: true,
          tier: true,
          showBranding: true,
          hideAttribution: true,
          primaryColor: true,
          selfManagedParticipantEmails: true,
          owner: { select: { banned: true } },
        },
      },
      scheduledEvent: {
        select: {
          id: true,
          start: true,
          end: true,
          allDay: true,
          status: true,
          conferencing: true,
        },
      },
    },
  });

  if (!poll) {
    return null;
  }

  const unavailable: PollUnavailableReason | null = poll.deleted
    ? "deleted"
    : poll.user?.banned || poll.space?.owner.banned
      ? "removed"
      : null;

  const availability = {
    id: poll.id,
    title: poll.title,
    authorName: poll.user?.name || "Guest",
    unavailable,
  };

  const guestClaim = poll.deleted
    ? null
    : {
        recoveryEmail: poll.recoveryEmail,
        ownerIsGuest: poll.user?.isAnonymous ?? false,
      };

  const sendsEventInvites = sendsParticipantEmail("event_invite", poll.space);

  if (unavailable) {
    return {
      availability,
      details: null,
      guestClaim,
      sendsEventInvites,
    };
  }

  const { spaceBrandingAllowed, spaceAttributionConfigurable } =
    await getInstancePolicy();
  const brandingActive = poll.space
    ? isSpaceBrandingActive({ ...poll.space, spaceBrandingAllowed })
    : false;

  const {
    scheduledEvent,
    deleted: _deleted,
    recoveryEmail: _recoveryEmail,
    user,
    space,
    conferencing,
    hideScores,
    resultsVisibility: storedResultsVisibility,
    ...pollFields
  } = poll;

  const resultsVisibility = getResultsVisibility({
    hideScores,
    resultsVisibility: storedResultsVisibility,
  });

  // The minted meeting is already public through the event's calendar
  // links, which this page offers to anyone holding the poll link.
  const eventConferencing =
    scheduledEvent && scheduledEvent.status !== "canceled"
      ? parseConferencing(scheduledEvent.conferencing, {
          scheduledEventId: scheduledEvent.id,
        })
      : null;

  const details = {
    ...pollFields,
    resultsVisibility,
    hideParticipants: resolveHideParticipants({
      resultsVisibility,
      hideParticipants: pollFields.hideParticipants,
    }),
    conferencing: parsePollConferencing(conferencing, { pollId: poll.id }),
    user: user ? { id: user.id, name: user.name, image: user.image } : null,
    space: space
      ? {
          name: space.name,
          image: space.image,
          tier: space.tier,
          showBranding: brandingActive,
          primaryColor: brandingActive ? space.primaryColor : null,
          hideAttribution: isSpaceAttributionHidden({
            ...space,
            spaceAttributionConfigurable,
          }),
        }
      : null,
    event: scheduledEvent
      ? {
          id: scheduledEvent.id,
          start: scheduledEvent.start,
          duration: scheduledEvent.allDay
            ? 0
            : Math.round(
                (scheduledEvent.end.getTime() -
                  scheduledEvent.start.getTime()) /
                  60_000,
              ),
          status: scheduledEvent.status,
          conferencingUri: eventConferencing
            ? getConferencingUri(eventConferencing)
            : null,
        }
      : null,
    inviteLink: shareUrl(`/invite/${poll.id}`),
  };

  return { availability, details, guestClaim, sendsEventInvites };
}

/**
 * Every response with its votes and edit token. Callers scope the output to
 * the viewer before it leaves the server: the token is the edit credential
 * and notes are for the host and their author only.
 */
export async function listPollParticipants({ pollId }: { pollId: string }) {
  const participants = await prisma.participant.findMany({
    where: { pollId },
    select: {
      id: true,
      name: true,
      email: true,
      userId: true,
      note: true,
      token: true,
      createdAt: true,
      votes: { select: { optionId: true, type: true } },
      user: { select: { image: true } },
    },
    orderBy: [{ createdAt: "desc" }, { name: "desc" }],
  });

  return participants.map(({ user, ...participant }) => ({
    ...participant,
    image: user?.image ?? null,
  }));
}

export async function listPollComments({
  pollId,
}: {
  pollId: string;
}): Promise<PollComment[]> {
  return prisma.comment.findMany({
    where: { pollId },
    select: {
      id: true,
      content: true,
      authorName: true,
      userId: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "asc" }],
  });
}

export async function searchPolls({
  scope,
  query,
  limit,
}: {
  scope: SpaceContentScope;
  query?: string;
  limit: number;
}) {
  return prisma.poll.findMany({
    where: {
      spaceId: scope.spaceId,
      deletedAt: null,
      ...(query && { title: { contains: query, mode: "insensitive" } }),
      ...(scope.createdBy && { userId: scope.createdBy }),
      // The poll page 404s a banned creator's poll; polls without a creator stay
      NOT: { user: { is: { banned: true } } },
    },
    select: { id: true, title: true, status: true },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

/**
 * What an edit checks before it moderates the new content: whether the poll
 * is still editable and whose account mints its meeting. Null when the poll
 * is gone or `userId` cannot manage it.
 */
export const getPollEditState = async ({
  pollId,
  userId,
}: {
  pollId: string;
  userId: string;
}) => {
  const { spacesAlwaysShared } = await getInstancePolicy();

  return prisma.poll.findFirst({
    where: pollAdminWhere({ pollId, userId, spacesAlwaysShared }),
    select: { status: true, userId: true, conferencing: true },
  });
};
