import "server-only";

import { prisma } from "@rallly/database";
import { needsReconnect } from "./utils";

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
        },
        orderBy: {
          name: "asc",
        },
      },
    },
  });

  return connections.map(({ credential, ...connection }) => ({
    ...connection,
    needsReconnect: needsReconnect({
      provider: connection.provider,
      credential,
    }),
  }));
};

export const getDefaultCalendar = async (userId: string) => {
  return await prisma.user.findUnique({
    where: { id: userId },
    select: { defaultDestinationCalendarId: true },
  });
};
