import "server-only";

import { prisma } from "@rallly/database";
import { isCalendarEventsEnabled } from "./constants";
import {
  canCreateCalendarEvents,
  isOwnedCalendar,
  needsReconnect,
} from "./utils";

export const getCalendars = async (userId: string) => {
  const connections = await prisma.calendarConnection.findMany({
    where: {
      userId,
    },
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

  return connections.map(
    ({ credential, providerCalendars, ...connection }) => ({
      ...connection,
      providerCalendars: providerCalendars.map(
        ({ isWritable, providerData, ...calendar }) => ({
          ...calendar,
          isOwned: isOwnedCalendar({ isWritable, providerData }),
        }),
      ),
      needsReconnect: needsReconnect({
        provider: connection.provider,
        credential,
      }),
      // Conflict checks work, but the user left out creating events.
      needsEventAccess:
        isCalendarEventsEnabled &&
        connection.provider === "google" &&
        !canCreateCalendarEvents({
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
