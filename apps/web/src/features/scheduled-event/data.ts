import "server-only";

import type { Prisma, ScheduledEventStatus } from "@rallly/database";
import { prisma } from "@rallly/database";
import { parseConferencing } from "@/features/conferencing/data";
import type { Conferencing } from "@/features/conferencing/schema";
import { parseLocation } from "@/features/location/data";
import type { Location } from "@/features/location/schema";
// From lib, not features/space: space imports this feature for its loaders,
// so importing space back would create a feature cycle.
import type { AuthorizedSpaceId, SpaceContentScope } from "@/lib/tenant-scope";
import { UNASSIGNED_MEMBER } from "@/lib/tenant-scope";
import type { Status } from "./schema";
import { pastScheduledEventWhere, upcomingScheduledEventWhere } from "./utils";

export function getPublicScheduledEvent(id: string) {
  return prisma.scheduledEvent.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      location: true,
      conferencing: true,
      start: true,
      end: true,
      allDay: true,
      timeZone: true,
      status: true,
      deletedAt: true,
      capacity: true,
      registrationOpen: true,
      hideAttendees: true,
      userId: true,
      spaceId: true,
      space: { select: { ownerId: true } },
    },
  });
}

// Backs the unauthenticated /api/event/:id calendar routes. The host is
// selected as the ICS organizer, matching the copy attached to the RSVP
// confirmation email: same UID, same ORGANIZER, so the downloaded and emailed
// events reconcile in the attendee's calendar instead of conflicting.
// Soft-deleted events are excluded here rather than at the call site so the
// route cannot forget the filter.
export async function getScheduledEventCalendarData(id: string) {
  const event = await prisma.scheduledEvent.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      uid: true,
      sequence: true,
      title: true,
      description: true,
      location: true,
      conferencing: true,
      start: true,
      end: true,
      allDay: true,
      timeZone: true,
      status: true,
      user: { select: { name: true, email: true } },
      space: { select: { owner: { select: { name: true, email: true } } } },
    },
  });

  if (!event) {
    return null;
  }

  const { user, space, ...rest } = event;
  return { ...rest, host: user ?? space.owner };
}

/** Every event a poll has booked, the canceled ones included. */
export function listPollEvents({
  pollId,
  spaceId,
}: {
  pollId: string;
  spaceId: AuthorizedSpaceId;
}) {
  return prisma.scheduledEvent.findMany({
    where: { pollId, spaceId, deletedAt: null },
    select: {
      id: true,
      title: true,
      start: true,
      end: true,
      allDay: true,
      timeZone: true,
      status: true,
      userId: true,
    },
  });
}

/**
 * What canceling an event needs: the fields the member ability checks and
 * the invite's organizer. Null when the event is not in the space.
 */
export async function getScheduledEventForCancellation({
  eventId,
  spaceId,
}: {
  eventId: string;
  spaceId: AuthorizedSpaceId;
}) {
  const event = await prisma.scheduledEvent.findFirst({
    where: { id: eventId, spaceId },
    select: {
      id: true,
      spaceId: true,
      userId: true,
      user: { select: { name: true, email: true } },
      space: { select: { owner: { select: { name: true, email: true } } } },
      poll: { select: { user: { select: { name: true, email: true } } } },
    },
  });

  if (!event) {
    return null;
  }

  // Calendars only honor a cancellation from the invite's organizer:
  // the poll's owner, as the invite names them, whoever cancels it.
  const organizer = event.poll?.user ?? event.user ?? event.space.owner;

  return {
    id: event.id,
    spaceId: event.spaceId,
    userId: event.userId,
    organizer: { name: organizer.name, email: organizer.email },
  };
}

// Everything the RSVP confirmation email needs: ICS identity (uid/sequence),
// event details, the host as organizer, and the space's branding fields.
export async function getScheduledEventRsvpEmailData(eventId: string) {
  const event = await prisma.scheduledEvent.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      uid: true,
      sequence: true,
      title: true,
      description: true,
      location: true,
      conferencing: true,
      start: true,
      end: true,
      allDay: true,
      timeZone: true,
      user: { select: { name: true, email: true } },
      space: {
        select: {
          tier: true,
          showBranding: true,
          hideAttribution: true,
          primaryColor: true,
          image: true,
          selfManagedParticipantEmails: true,
          owner: { select: { name: true, email: true } },
        },
      },
    },
  });

  if (!event) {
    return null;
  }

  const { user, ...rest } = event;
  return { ...rest, host: user ?? event.space.owner };
}

// Live count of accepted registrations. Kept separate from the event read so
// the (stable) event can be cached while this churns on every RSVP, and so the
// capacity gate always sees a fresh count.
export function getEventAcceptedCount({ eventId }: { eventId: string }) {
  return prisma.scheduledEventInvite.count({
    where: { scheduledEventId: eventId, status: "accepted" },
  });
}

// A capped slice of accepted attendees for the avatar preview — never the full
// list, which is unbounded. Pair with getEventAcceptedCount for the total.
export async function getEventAttendeePreview({
  eventId,
  take,
}: {
  eventId: string;
  take: number;
}) {
  const invites = await prisma.scheduledEventInvite.findMany({
    where: { scheduledEventId: eventId, status: "accepted" },
    select: {
      id: true,
      inviteeName: true,
      user: { select: { image: true } },
    },
    orderBy: { createdAt: "asc" },
    take,
  });

  return invites.map((invite) => ({
    id: invite.id,
    name: invite.inviteeName,
    image: invite.user?.image ?? undefined,
  }));
}

// Looks up the current user's registration for an event, keyed by the user
// (real or anonymous) the invite is tied to. Returns the invite the public
// event page needs to render the "you're going" state, or null.
export function getEventRegistration({
  eventId,
  userId,
}: {
  eventId: string;
  userId: string;
}) {
  return prisma.scheduledEventInvite.findFirst({
    where: {
      scheduledEventId: eventId,
      inviteeId: userId,
      status: { not: "pending" },
    },
    select: {
      uid: true,
      inviteeName: true,
      inviteeEmail: true,
    },
  });
}

export type ScheduledEventDTO = {
  id: string;
  title: string;
  description: string | null;
  location: Location | null;
  conferencing: Conferencing | null;
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  status: ScheduledEventStatus;
};

export function createScheduledEventDTO(event: {
  id: string;
  title: string;
  description: string | null;
  location: Prisma.JsonValue | null;
  conferencing: Prisma.JsonValue | null;
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  status: ScheduledEventStatus;
}): ScheduledEventDTO {
  const location = parseLocation(event.location, {
    scheduledEventId: event.id,
  });
  const conferencing = parseConferencing(event.conferencing, {
    scheduledEventId: event.id,
  });
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    location,
    conferencing,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone,
    status: event.status,
  };
}

// Common event selection fields
const eventSelectFields = {
  id: true,
  title: true,
  description: true,
  location: true,
  conferencing: true,
  start: true,
  end: true,
  allDay: true,
  timeZone: true,
  status: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      image: true,
    },
  },
  invites: {
    select: {
      id: true,
      inviteeName: true,
      user: {
        select: {
          image: true,
        },
      },
    },
  },
} as const;

// Type for raw event data from database
type RawEventData = {
  id: string;
  title: string;
  description: string | null;
  location: Prisma.JsonValue | null;
  conferencing: Prisma.JsonValue | null;
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  status: ScheduledEventStatus;
  userId: string | null;
  user: {
    id: string;
    name: string;
    image: string | null;
  } | null;
  invites: Array<{
    id: string;
    inviteeName: string;
    user: {
      image: string | null;
    } | null;
  }>;
};

// Common event transformation function
function transformEvent(event: RawEventData) {
  const dto = createScheduledEventDTO(event);
  return {
    ...dto,
    createdBy: event.user
      ? {
          id: event.user.id,
          name: event.user.name,
          image: event.user.image ?? undefined,
        }
      : null,
    invites: event.invites.map((invite) => ({
      id: invite.id,
      inviteeName: invite.inviteeName,
      inviteeImage: invite.user?.image ?? undefined,
    })),
  };
}

// Common base where clause builder
function buildBaseWhere(
  scope: SpaceContentScope,
  search?: string,
  member?: string,
): Prisma.ScheduledEventWhereInput {
  const baseWhere: Prisma.ScheduledEventWhereInput = {
    spaceId: scope.spaceId,
    deletedAt: null,
  };

  if (search) {
    baseWhere.title = { contains: search, mode: "insensitive" };
  }

  // The scope restriction and the member filter both apply: a restricted
  // member asking for someone else's events gets an empty result.
  const isUnassigned = member === UNASSIGNED_MEMBER;
  const creators = [
    ...(scope.createdBy && !(isUnassigned && scope.managesUnassigned)
      ? [{ userId: scope.createdBy }]
      : []),
    ...(member ? [{ userId: isUnassigned ? null : member }] : []),
  ];

  if (creators.length > 0) {
    baseWhere.AND = creators;
  }

  return baseWhere;
}

export async function hasUnassignedEvents({
  spaceId,
}: {
  spaceId: AuthorizedSpaceId;
}) {
  const event = await prisma.scheduledEvent.findFirst({
    where: { spaceId, userId: null, deletedAt: null },
    select: { id: true },
  });
  return event !== null;
}

// Get upcoming events (confirmed events in the future)
/**
 * Events ahead that go with the user's account: those they host, in any space,
 * and everyone's in the spaces they own.
 */
export async function getUpcomingEventCountForAccountDeletion({
  userId,
  timeZone,
}: {
  userId: string;
  timeZone: string;
}) {
  return prisma.scheduledEvent.count({
    where: {
      AND: [
        { OR: [{ userId }, { space: { ownerId: userId } }] },
        upcomingScheduledEventWhere({ now: new Date(), timeZone }),
      ],
    },
  });
}

export const getUpcomingEvents = async ({
  search,
  member,
  page = 1,
  pageSize = 20,
  scope,
  timeZone,
}: {
  search?: string;
  member?: string;
  page?: number;
  pageSize?: number;
  scope: SpaceContentScope;
  timeZone: string;
}) => {
  const where: Prisma.ScheduledEventWhereInput = {
    ...buildBaseWhere(scope, search, member),
    ...upcomingScheduledEventWhere({ now: new Date(), timeZone }),
  };

  const [totalCount, allEvents] = await prisma.$transaction([
    prisma.scheduledEvent.count({ where }),
    prisma.scheduledEvent.findMany({
      where,
      select: eventSelectFields,
      orderBy: [{ start: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const events = allEvents.map(transformEvent);

  const totalPages = Math.ceil(totalCount / pageSize);
  const hasNextPage = page < totalPages;

  return {
    events,
    total: totalCount,
    totalPages,
    hasNextPage,
    currentPage: page,
  };
};

// Get past events (confirmed events in the past)
export const getPastEvents = async ({
  search,
  member,
  page = 1,
  pageSize = 20,
  scope,
  timeZone,
}: {
  search?: string;
  member?: string;
  page?: number;
  pageSize?: number;
  scope: SpaceContentScope;
  timeZone: string;
}) => {
  const where: Prisma.ScheduledEventWhereInput = {
    ...buildBaseWhere(scope, search, member),
    ...pastScheduledEventWhere({ now: new Date(), timeZone }),
  };

  const [totalCount, allEvents] = await prisma.$transaction([
    prisma.scheduledEvent.count({ where }),
    prisma.scheduledEvent.findMany({
      where,
      select: eventSelectFields,
      orderBy: [{ start: "desc" }], // Past events: most recent first
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const events = allEvents.map(transformEvent);

  const totalPages = Math.ceil(totalCount / pageSize);
  const hasNextPage = page < totalPages;

  return {
    events,
    total: totalCount,
    totalPages,
    hasNextPage,
    currentPage: page,
  };
};

// Get unconfirmed events
export const getUnconfirmedEvents = async ({
  search,
  member,
  page = 1,
  pageSize = 20,
  scope,
}: {
  search?: string;
  member?: string;
  page?: number;
  pageSize?: number;
  scope: SpaceContentScope;
}) => {
  const where: Prisma.ScheduledEventWhereInput = {
    ...buildBaseWhere(scope, search, member),
    status: "unconfirmed",
  };

  const [totalCount, allEvents] = await prisma.$transaction([
    prisma.scheduledEvent.count({ where }),
    prisma.scheduledEvent.findMany({
      where,
      select: eventSelectFields,
      orderBy: [{ start: "asc" }], // Unconfirmed events: earliest first
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const events = allEvents.map(transformEvent);

  const totalPages = Math.ceil(totalCount / pageSize);
  const hasNextPage = page < totalPages;

  return {
    events,
    total: totalCount,
    totalPages,
    hasNextPage,
    currentPage: page,
  };
};

// Get canceled events
export const getCanceledEvents = async ({
  search,
  member,
  page = 1,
  pageSize = 20,
  scope,
}: {
  search?: string;
  member?: string;
  page?: number;
  pageSize?: number;
  scope: SpaceContentScope;
}) => {
  const where: Prisma.ScheduledEventWhereInput = {
    ...buildBaseWhere(scope, search, member),
    status: "canceled",
  };

  const [totalCount, allEvents] = await prisma.$transaction([
    prisma.scheduledEvent.count({ where }),
    prisma.scheduledEvent.findMany({
      where,
      select: eventSelectFields,
      orderBy: [{ start: "desc" }], // Canceled events: most recent first
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const events = allEvents.map(transformEvent);

  const totalPages = Math.ceil(totalCount / pageSize);
  const hasNextPage = page < totalPages;

  return {
    events,
    total: totalCount,
    totalPages,
    hasNextPage,
    currentPage: page,
  };
};

// Main function that routes to specific loaders based on status
export const getEventsChronological = async ({
  status,
  search,
  member,
  page = 1,
  pageSize = 20,
  scope,
  timeZone,
}: {
  status?: Status;
  search?: string;
  member?: string;
  page?: number;
  pageSize?: number;
  scope: SpaceContentScope;
  timeZone: string;
}) => {
  const commonParams = { search, member, page, pageSize, scope };

  switch (status) {
    case "upcoming":
      return getUpcomingEvents({ ...commonParams, timeZone });
    case "past":
      return getPastEvents({ ...commonParams, timeZone });
    case "unconfirmed":
      return getUnconfirmedEvents(commonParams);
    case "canceled":
      return getCanceledEvents(commonParams);
    default:
      // If no status specified, default to upcoming
      return getUpcomingEvents({ ...commonParams, timeZone });
  }
};

// Everything an invite email is built from, read at send time so the email
// describes the event as it is when it goes out. The poll owner is the
// organizer and host, as on the confirmation the host receives; the space
// owner is for a poll nobody is assigned to.
export function getInviteEmailData({ uid }: { uid: string }) {
  return prisma.scheduledEventInvite.findUnique({
    where: { uid },
    select: {
      inviteeName: true,
      inviteeEmail: true,
      inviteeLocale: true,
      inviteeTimeZone: true,
      status: true,
      scheduledEvent: {
        select: {
          id: true,
          uid: true,
          sequence: true,
          title: true,
          description: true,
          location: true,
          conferencing: true,
          start: true,
          end: true,
          allDay: true,
          timeZone: true,
          status: true,
          deletedAt: true,
          space: {
            select: {
              tier: true,
              showBranding: true,
              hideAttribution: true,
              primaryColor: true,
              image: true,
              selfManagedParticipantEmails: true,
              owner: { select: { name: true, email: true, banned: true } },
            },
          },
          poll: {
            select: {
              id: true,
              user: { select: { name: true, email: true, banned: true } },
            },
          },
        },
      },
    },
  });
}

export async function searchScheduledEvents({
  scope,
  query,
  limit,
}: {
  scope: SpaceContentScope;
  query?: string;
  limit: number;
}) {
  return prisma.scheduledEvent.findMany({
    where: buildBaseWhere(scope, query),
    select: {
      id: true,
      title: true,
      start: true,
      end: true,
      allDay: true,
      timeZone: true,
      status: true,
    },
    orderBy: [{ start: "desc" }, { id: "desc" }],
    take: limit,
  });
}
