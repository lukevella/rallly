import "server-only";

import { prisma } from "@rallly/database";
import { getCalendarAccess } from "@/features/calendars/data";
import { canCreateEventsIn } from "../utils";
import { CALENDAR_ENTRY_CLAIM_TIMEOUT_MS } from "./constants";
import { alwaysNotifiesGuests } from "./utils";

const destinationSelect = {
  providerCalendarId: true,
  timeZone: true,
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
} as const;

/**
 * The calendar to create a user's event in: the given one, or their default.
 * Null when there is none, it isn't theirs, or Rallly may not create events
 * in it.
 */
export async function getCalendarDestination({
  userId,
  calendarId,
}: {
  userId: string;
  calendarId?: string;
}) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      defaultDestinationCalendar: { select: destinationSelect },
    },
  });
  if (!user || !getCalendarAccess(user.email).calendarEvents) {
    return null;
  }
  const calendar = calendarId
    ? await prisma.providerCalendar.findUnique({
        where: { id: calendarId, calendarConnection: { userId } },
        select: destinationSelect,
      })
    : user.defaultDestinationCalendar;
  if (!calendar || !canCreateEventsIn({ calendar, userId })) {
    return null;
  }
  const connection = calendar.calendarConnection;
  return {
    provider: connection.provider,
    providerAccountId: connection.providerAccountId,
    providerCalendarId: calendar.providerCalendarId,
    timeZone: calendar.timeZone,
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

/** See `alwaysNotifiesGuests`. */
export async function getAlwaysNotifiesGuests(scheduledEventId: string) {
  return alwaysNotifiesGuests(
    await prisma.calendarEntry.findUnique({
      where: { scheduledEventId },
      select: { provider: true, status: true },
    }),
  );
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
      timeZone: true,
      showGuestList: true,
      user: { select: { banned: true, email: true } },
      scheduledEvent: {
        select: {
          id: true,
          userId: true,
          status: true,
          title: true,
          description: true,
          location: true,
          conferencing: true,
          start: true,
          end: true,
          allDay: true,
          timeZone: true,
          invites: {
            where: { onGuestList: true },
            select: { uid: true, inviteeName: true, inviteeEmail: true },
          },
          polls: { select: { id: true, userId: true }, take: 1 },
          space: {
            select: {
              tier: true,
              selfManagedParticipantEmails: true,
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
  const connection = await prisma.calendarConnection.findUnique({
    where: {
      user_provider_account_unique: {
        userId: entry.userId,
        provider: entry.provider,
        providerAccountId: entry.providerAccountId,
      },
    },
    select: { email: true },
  });
  return { ...entry, organizerEmail: connection?.email };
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
