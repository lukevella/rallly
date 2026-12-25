import "server-only";

import { prisma } from "@rallly/database";
import { isCalendarEventsEnabled } from "@/features/calendars/constants";
import { canCreateCalendarEvents, isOwnedCalendar } from "../utils";
import { CALENDAR_ENTRY_CLAIM_TIMEOUT_MS } from "./constants";

/**
 * The calendar a user's events are created in: their default one. Null when
 * they have none, or Rallly may not create events in it.
 */
export async function getCalendarDestination({ userId }: { userId: string }) {
  if (!isCalendarEventsEnabled) {
    return null;
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      defaultDestinationCalendar: {
        select: {
          providerCalendarId: true,
          isDeleted: true,
          isWritable: true,
          providerData: true,
          calendarConnection: {
            select: {
              userId: true,
              provider: true,
              providerAccountId: true,
              credential: { select: { scopes: true } },
            },
          },
        },
      },
    },
  });
  const calendar = user?.defaultDestinationCalendar;
  if (!calendar || calendar.isDeleted || !isOwnedCalendar(calendar)) {
    return null;
  }
  const { credential, ...connection } = calendar.calendarConnection;
  if (
    connection.userId !== userId ||
    !canCreateCalendarEvents({
      provider: connection.provider,
      scopes: credential.scopes,
    })
  ) {
    return null;
  }
  return {
    provider: connection.provider,
    providerAccountId: connection.providerAccountId,
    providerCalendarId: calendar.providerCalendarId,
  };
}

/** The credential that reaches a calendar account, if it is still connected. */
export function getCalendarAccountConnection({
  userId,
  provider,
  providerAccountId,
}: {
  userId: string;
  provider: string;
  providerAccountId: string;
}) {
  return prisma.calendarConnection.findUnique({
    where: {
      user_provider_account_unique: { userId, provider, providerAccountId },
    },
    select: { credentialId: true },
  });
}

/** Everything the event in the host's calendar is built from. */
export async function getCalendarEntryForCreate(scheduledEventId: string) {
  const entry = await prisma.calendarEntry.findUnique({
    where: { scheduledEventId },
    select: {
      userId: true,
      provider: true,
      providerAccountId: true,
      providerCalendarId: true,
      status: true,
      user: { select: { timeZone: true } },
      scheduledEvent: {
        select: {
          id: true,
          userId: true,
          title: true,
          description: true,
          location: true,
          conferencing: true,
          start: true,
          end: true,
          allDay: true,
          timeZone: true,
          hideAttendees: true,
          invites: {
            where: { onGuestList: true },
            select: { uid: true, inviteeName: true, inviteeEmail: true },
          },
          polls: { select: { id: true }, take: 1 },
          space: {
            select: {
              tier: true,
              showBranding: true,
              hideAttribution: true,
              primaryColor: true,
              image: true,
            },
          },
        },
      },
    },
  });
  if (!entry) {
    return null;
  }
  const [connection, calendar] = await Promise.all([
    prisma.calendarConnection.findUnique({
      where: {
        user_provider_account_unique: {
          userId: entry.userId,
          provider: entry.provider,
          providerAccountId: entry.providerAccountId,
        },
      },
      select: { email: true },
    }),
    prisma.providerCalendar.findFirst({
      where: {
        providerCalendarId: entry.providerCalendarId,
        calendarConnection: {
          userId: entry.userId,
          provider: entry.provider,
          providerAccountId: entry.providerAccountId,
        },
      },
      select: { timeZone: true },
    }),
  ]);
  return {
    ...entry,
    organizerEmail: connection?.email,
    calendarTimeZone: calendar?.timeZone ?? null,
  };
}

/**
 * Entries a scheduled run has to finish: creates cut off before their outcome
 * was recorded, and removals that are due.
 */
export function listDueCalendarEntries({
  now,
  limit,
}: {
  now: Date;
  limit: number;
}) {
  const staleBefore = new Date(now.getTime() - CALENDAR_ENTRY_CLAIM_TIMEOUT_MS);
  const unclaimed = [{ claimedAt: null }, { claimedAt: { lt: staleBefore } }];
  return prisma.calendarEntry.findMany({
    where: {
      OR: [
        { status: "pending", OR: unclaimed },
        { status: "removing", nextAttemptAt: { lte: now }, OR: unclaimed },
      ],
    },
    select: { scheduledEventId: true, status: true },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });
}

/** What the email asking the host to remove an event is built from. */
export function getCalendarEntryForEmail(id: string) {
  return prisma.calendarEntry.findUnique({
    where: { id },
    select: {
      status: true,
      url: true,
      notifyGuests: true,
      user: {
        select: { name: true, email: true, locale: true, banned: true },
      },
      scheduledEvent: { select: { title: true } },
    },
  });
}
