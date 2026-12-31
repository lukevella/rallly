import "server-only";

import { prisma } from "@rallly/database";
import type { ContactScope } from "../types";
import { contactScopeWhere } from "../utils";
import type { ContactGroupDTO } from "./types";

export async function listContactGroups({ scope }: { scope: ContactScope }) {
  const groups = await prisma.contactGroup.findMany({
    where: contactScopeWhere(scope),
    select: {
      id: true,
      name: true,
      _count: {
        select: { members: { where: { contact: contactScopeWhere(scope) } } },
      },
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
  scope,
  query,
}: {
  scope: ContactScope;
  /** Escaped for LIKE. Matches any part of the name. */
  query?: string;
}) {
  const groups = await prisma.contactGroup.findMany({
    where: {
      ...contactScopeWhere(scope),
      members: { some: {} },
      ...(query
        ? { name: { contains: query, mode: "insensitive" as const } }
        : {}),
    },
    select: {
      id: true,
      name: true,
      _count: {
        select: { members: { where: { contact: contactScopeWhere(scope) } } },
      },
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
  scope,
  emails,
}: {
  scope: ContactScope;
  /** Lowercase. */
  emails: string[];
}) {
  if (emails.length === 0) {
    return new Map<string, string[]>();
  }
  const contacts = await prisma.contact.findMany({
    where: {
      ...contactScopeWhere(scope),
      email: { in: emails },
      groups: { some: {} },
    },
    select: {
      email: true,
      groups: {
        where: { group: contactScopeWhere(scope) },
        select: { groupId: true },
      },
    },
  });
  return new Map(
    contacts.map(({ email, groups }) => [
      email.toLowerCase(),
      groups.map(({ groupId }) => groupId),
    ]),
  );
}

/** Everyone in a group, or null when it isn't in the scope. */
export async function getContactGroupMembers({
  scope,
  groupId,
}: {
  scope: ContactScope;
  groupId: string;
}) {
  const group = await prisma.contactGroup.findFirst({
    where: { id: groupId, ...contactScopeWhere(scope) },
    select: {
      members: {
        where: { contact: contactScopeWhere(scope) },
        select: { contact: { select: { email: true, name: true } } },
        orderBy: [{ contact: { name: "asc" } }, { contact: { email: "asc" } }],
      },
    },
  });
  return group?.members.map(({ contact }) => contact) ?? null;
}
