import "server-only";

import { prisma } from "@rallly/database";
import {
  calendarsTestUserEmails,
  isCalendarEventsEnabled,
  isCalendarsEnabled,
  isMicrosoftAppConfigured,
  isOutlookCalendarEnabled,
} from "./constants";
import {
  canCreateCalendarEvents,
  getCalendarColor,
  isOwnedCalendar,
  needsReconnect,
  resolveCalendarAccess,
} from "./utils";

/** The calendar features a user has. Check this, not the instance's flags. */
export function getCalendarAccess(email: string | undefined) {
  return resolveCalendarAccess({
    email,
    testUserEmails: calendarsTestUserEmails,
    isCalendarsEnabled,
    isCalendarEventsEnabled,
    isOutlookCalendarEnabled,
    isMicrosoftAppConfigured,
  });
}

export const getCalendars = async ({
  userId,
  email,
}: {
  userId: string;
  email: string;
}) => {
  const connections = await prisma.calendarConnection.findMany({
    where: {
      userId,
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      displayName: true,
      email: true,
      provider: true,
      integrationId: true,
      credential: { select: { scopes: true } },
      providerCalendars: {
        where: {
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
          isSelected: true,
          isWritable: true,
          providerData: true,
        },
        orderBy: {
          name: "asc",
        },
      },
    },
  });

  const { calendarEvents } = getCalendarAccess(email);

  return connections.map(
    ({ credential, providerCalendars, ...connection }) => ({
      ...connection,
      providerCalendars: providerCalendars.map(
        ({ isWritable, providerData, ...calendar }) => ({
          ...calendar,
          color: getCalendarColor(providerData),
          isOwned: isOwnedCalendar({ isWritable, providerData }),
        }),
      ),
      needsReconnect: needsReconnect({
        provider: connection.provider,
        credential,
      }),
      // Conflict checks work, but the user left out creating events.
      needsEventAccess:
        calendarEvents &&
        connection.provider === "google" &&
        !canCreateCalendarEvents({
          provider: connection.provider,
          scopes: credential.scopes,
        }),
      canCreateEvents: canCreateCalendarEvents({
        provider: connection.provider,
        scopes: credential.scopes,
      }),
    }),
  );
};

export const getDefaultCalendar = async (userId: string) => {
  return await prisma.user.findUnique({
    where: { id: userId },
    select: { defaultDestinationCalendarId: true },
  });
};
