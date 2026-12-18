import "server-only";

import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { after } from "next/server";
import { loadCredential } from "@/features/credentials/data";
import { fromPrisma } from "@/lib/effect/db";
import type { UserInfo } from "@/lib/oauth/types";
import { revokeZoomToken } from "./service";

const logger = createLogger("conferencing/mutations");

export const createConferencingConnection = Effect.fn(
  "conferencing.createConferencingConnection",
)(function* ({
  userId,
  provider,
  providerAccountId,
  integrationId,
  credentialId,
  displayName,
  userInfo,
}: {
  userId: string;
  provider: string;
  providerAccountId: string;
  integrationId: string;
  credentialId: string;
  displayName: string;
  userInfo: UserInfo;
}) {
  const connection = yield* fromPrisma(() =>
    prisma.conferencingConnection.upsert({
      where: {
        user_provider_account_unique: {
          userId,
          provider,
          providerAccountId,
        },
      },
      create: {
        userId,
        provider,
        integrationId,
        credentialId,
        providerAccountId,
        email: userInfo.email,
        displayName,
      },
      update: {
        credentialId,
        email: userInfo.email,
      },
    }),
  );

  // A poll names only the provider, so a second account for the same
  // integration would never host a meeting. Connecting one replaces the rest.
  const replaced = yield* fromPrisma(() =>
    prisma.conferencingConnection.findMany({
      where: { userId, integrationId, id: { not: connection.id } },
      select: { id: true, provider: true, credentialId: true },
    }),
  );

  for (const previous of replaced) {
    yield* removeConferencingConnection(previous);
  }

  return connection;
});

export const disconnectConferencingConnection = Effect.fn(
  "conferencing.disconnectConferencingConnection",
)(function* ({ userId, id }: { userId: string; id: string }) {
  const connection = yield* fromPrisma(() =>
    prisma.conferencingConnection.findFirst({
      where: { id, userId },
      select: { id: true, provider: true, credentialId: true },
    }),
  );

  if (!connection) {
    return { ok: false as const, reason: "not_found" as const };
  }

  yield* removeConferencingConnection(connection);

  return { ok: true as const };
});

const removeConferencingConnection = Effect.fnUntraced(function* ({
  id,
  provider,
  credentialId,
}: {
  id: string;
  provider: string;
  credentialId: string;
}) {
  // Read before the delete, which takes the tokens needed to revoke the grant.
  // A credential that cannot be read must not block the disconnect.
  const credential =
    provider === "zoom"
      ? yield* fromPrisma(() => loadCredential(credentialId)).pipe(
          Effect.catchTag("DatabaseError", (error) =>
            Effect.sync(() => {
              logger.warn(
                { err: error.cause, credentialId },
                "Failed to read credential",
              );
              return null;
            }),
          ),
        )
      : null;

  // A Google credential can also back a calendar connection on the same
  // account, so the credential goes only once nothing references it.
  const [, { count }] = yield* fromPrisma(() =>
    prisma.$transaction([
      prisma.conferencingConnection.delete({ where: { id } }),
      prisma.credential.deleteMany({
        where: {
          id: credentialId,
          calendarConnections: { none: {} },
          conferencingConnections: { none: {} },
        },
      }),
    ]),
  );

  if (count > 0 && credential) {
    // The disconnect is done once the rows are gone; Zoom need not answer first.
    yield* Effect.sync(() => after(() => revokeZoomToken({ credential })));
  }
});

// Zoom has already revoked the grant, so unlike a disconnect there is nothing
// to revoke. The Zoom user id is global, so every Rallly account that linked it
// loses the connection, and every Zoom credential for it goes, including one
// an earlier disconnect left behind. A reconnect rewrites both rows, so rows
// written after the deauthorization belong to a newer grant and stay, even
// when this notice arrives late or is retried.
export const removeDeauthorizedZoomUser = Effect.fn(
  "conferencing.removeDeauthorizedZoomUser",
)(function* ({
  zoomUserId,
  deauthorizedAt,
}: {
  zoomUserId: string;
  deauthorizedAt: Date;
}) {
  const revoked = {
    provider: "zoom",
    providerAccountId: zoomUserId,
    updatedAt: { lte: deauthorizedAt },
  };
  const [connections, credentials] = yield* fromPrisma(() =>
    prisma.$transaction([
      prisma.conferencingConnection.deleteMany({ where: revoked }),
      prisma.credential.deleteMany({
        where: {
          ...revoked,
          calendarConnections: { none: {} },
          conferencingConnections: { none: {} },
        },
      }),
    ]),
  );
  return {
    removedConnections: connections.count,
    removedCredentials: credentials.count,
  };
});
