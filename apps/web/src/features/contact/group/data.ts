import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { ContactGroupDTO } from "./types";

export async function listContactGroups({
  spaceId,
}: {
  spaceId: AuthorizedSpaceId;
}) {
  const groups = await prisma.contactGroup.findMany({
    where: { spaceId },
    select: {
      id: true,
      name: true,
      _count: { select: { members: true } },
    },
    orderBy: { name: "asc" },
  });
  return groups.map(({ _count, ...group }) => ({
    ...group,
    contactCount: _count.members,
  })) satisfies ContactGroupDTO[];
}

/** Groups with someone in them, optionally only those a search matches. */
export async function searchContactGroups({
  spaceId,
  query,
}: {
  spaceId: AuthorizedSpaceId;
  /** Escaped for LIKE. Matches any part of the name. */
  query?: string;
}) {
  const groups = await prisma.contactGroup.findMany({
    where: {
      spaceId,
      members: { some: {} },
      ...(query
        ? { name: { contains: query, mode: "insensitive" as const } }
        : {}),
    },
    select: {
      id: true,
      name: true,
      _count: { select: { members: true } },
    },
    orderBy: { name: "asc" },
  });
  return groups.map(({ _count, ...group }) => ({
    ...group,
    contactCount: _count.members,
  })) satisfies ContactGroupDTO[];
}

/** The groups each of these addresses is in, for those who are contacts. */
export async function listContactGroupIdsByEmail({
  spaceId,
  emails,
}: {
  spaceId: AuthorizedSpaceId;
  /** Lowercase. */
  emails: string[];
}) {
  if (emails.length === 0) {
    return new Map<string, string[]>();
  }
  const contacts = await prisma.contact.findMany({
    where: { spaceId, email: { in: emails }, groups: { some: {} } },
    select: { email: true, groups: { select: { groupId: true } } },
  });
  return new Map(
    contacts.map(({ email, groups }) => [
      email.toLowerCase(),
      groups.map(({ groupId }) => groupId),
    ]),
  );
}

/** Everyone in a group, or null when it isn't in the space. */
export async function getContactGroupMembers({
  spaceId,
  groupId,
}: {
  spaceId: AuthorizedSpaceId;
  groupId: string;
}) {
  const group = await prisma.contactGroup.findFirst({
    where: { id: groupId, spaceId },
    select: {
      members: {
        select: { contact: { select: { email: true, name: true } } },
        orderBy: [{ contact: { name: "asc" } }, { contact: { email: "asc" } }],
      },
    },
  });
  return group?.members.map(({ contact }) => contact) ?? null;
}
