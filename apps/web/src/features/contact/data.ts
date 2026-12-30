import "server-only";

import type { Prisma } from "@rallly/database";
import { prisma } from "@rallly/database";
import {
  getActiveSpaceForUser,
  getSpaceSharing,
  listSpacesForUser,
} from "@/features/space/data";
import type { AuthorizedSpaceId, SpaceDTO } from "@/features/space/types";
import { createSpaceContentScope } from "@/features/space/utils";
import { AppError } from "@/lib/errors/app-error";
import type { ContactSelection } from "./schema";
import type { ContactListItem, ContactScope } from "./types";
import { contactScopeWhere } from "./utils";

/**
 * Which contacts and groups a member sees: every one in a shared space, and
 * otherwise only their own.
 */
export function createContactScope({
  space,
  userId,
}: {
  space: Pick<SpaceDTO, "id" | "ownerId" | "shared">;
  userId: string;
}): ContactScope {
  return {
    ...createSpaceContentScope({ space, userId }),
    spaceOwnerId: space.ownerId,
  };
}

/** The active space, for actions. */
export async function getContactsSpaceForUser(userId: string) {
  const space = await getActiveSpaceForUser(userId);

  if (!space) {
    throw new AppError({ code: "NOT_FOUND", message: "Space not found" });
  }

  return space;
}

/**
 * The user's contacts in one of their spaces, or null when it isn't theirs.
 * For content that belongs to a space which may not be the active one.
 */
export async function findContactScope({
  spaceId,
  userId,
}: {
  spaceId: string;
  userId: string;
}) {
  const spaces = await listSpacesForUser(userId);
  const space = spaces.find(({ id }) => id === spaceId);
  return space ? createContactScope({ space, userId }) : null;
}

/**
 * The contacts an API key reaches. The key is the space's credential and only
 * its owner can create one, so it sees what the owner sees.
 */
export async function getApiContactScope({
  spaceId,
}: {
  spaceId: AuthorizedSpaceId;
}) {
  const { ownerId, shared } = await getSpaceSharing({ spaceId });
  return createContactScope({
    space: { id: spaceId, ownerId, shared },
    userId: ownerId,
  });
}

const contactSelect = {
  id: true,
  email: true,
  name: true,
} as const;

/** The contacts a search and group filter match. */
function contactsWhere({
  scope,
  query,
  groupIds,
  joinedBy,
}: {
  scope: ContactScope;
  query?: string;
  groupIds?: string[];
  /** Leaves out contacts who joined the groups later. */
  joinedBy?: Date;
}): Prisma.ContactWhereInput {
  return {
    ...contactScopeWhere(scope),
    ...(groupIds
      ? {
          groups: {
            some: {
              groupId: { in: groupIds },
              ...(joinedBy ? { createdAt: { lte: joinedBy } } : {}),
            },
          },
        }
      : {}),
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: "insensitive" as const } },
            { email: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
}

/**
 * The contacts a bulk action applies to. "All" uses the list's own filter, so
 * it covers exactly what the list showed: a contact added, edited or put in
 * the group since then may never have been on it, so it is left out. Nothing
 * is selected when the list was the member's own and has since become the
 * space's, because it no longer says which contacts were theirs.
 */
export function selectedContactsWhere({
  scope,
  selection,
}: {
  scope: ContactScope;
  selection: ContactSelection;
}): Prisma.ContactWhereInput {
  if (selection.mode === "some") {
    return { ...contactScopeWhere(scope), id: { in: selection.ids } };
  }
  if (scope.createdBy === undefined && !selection.shared) {
    return { id: { in: [] } };
  }
  return {
    ...contactsWhere({
      scope,
      query: selection.query,
      groupIds: selection.groupIds,
      joinedBy: selection.asOf,
    }),
    id: { notIn: selection.excludedIds },
    updatedAt: { lte: selection.asOf },
  };
}

export async function listContacts({
  scope,
  query,
  groupIds,
  page,
  pageSize,
}: {
  scope: ContactScope;
  /** Matches any part of the name or the address, ignoring case. */
  query?: string;
  /** Only contacts in at least one of these groups. */
  groupIds?: string[];
  /** Counted from 1. */
  page: number;
  pageSize: number;
}) {
  const where = contactsWhere({ scope, query, groupIds });
  // Taken before the count, so a contact the count missed is never older.
  const asOf = new Date();
  const [contacts, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: {
        ...contactSelect,
        groups: {
          where: { group: contactScopeWhere(scope) },
          select: { group: { select: { id: true, name: true } } },
          orderBy: { group: { name: "asc" } },
        },
      },
      // The address is unique within the scope, so the order is total and
      // pages never overlap.
      orderBy: [{ name: "asc" }, { email: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.contact.count({ where }),
  ]);

  return {
    contacts: contacts.map((contact) => ({
      ...contact,
      groups: contact.groups.map(({ group }) => group),
    })) satisfies ContactListItem[],
    hasNextPage: page * pageSize < total,
    /** Contacts matching the search and groups, across all pages. */
    total,
    /** When the list was read. */
    asOf,
    /** Whether it covers every member's contacts. */
    shared: scope.createdBy === undefined,
  };
}

/** The contacts matching a search, up to a limit. */
export async function searchContacts({
  scope,
  query,
  limit,
}: {
  scope: ContactScope;
  /** Escaped for LIKE. Matches any part of the name or the address. */
  query: string;
  limit: number;
}) {
  return prisma.contact.findMany({
    where: contactsWhere({ scope, query }),
    select: contactSelect,
    orderBy: [{ name: "asc" }, { email: "asc" }],
    take: limit,
  });
}

/** The contacts who have one of these addresses, ignoring case. */
export async function listContactsByEmail({
  scope,
  emails,
}: {
  scope: ContactScope;
  emails: string[];
}) {
  return prisma.contact.findMany({
    where: { ...contactScopeWhere(scope), email: { in: emails } },
    select: contactSelect,
  });
}

export async function hasContacts({ scope }: { scope: ContactScope }) {
  const contact = await prisma.contact.findFirst({
    where: contactScopeWhere(scope),
    select: { id: true },
  });
  return contact !== null;
}

const contactDetailSelect = (scope: ContactScope) =>
  ({
    ...contactSelect,
    createdAt: true,
    updatedAt: true,
    groups: {
      where: { group: contactScopeWhere(scope) },
      select: { group: { select: { id: true, name: true } } },
      orderBy: { group: { name: "asc" } },
    },
  }) satisfies Prisma.ContactSelect;

/**
 * Contacts in a stable order, one page at a time. Contacts are deleted for
 * good, so the page starts after the cursor's id rather than at its row: a
 * cursor whose contact is gone still finds the rest.
 */
export async function listContactsAfter({
  scope,
  email,
  groupId,
  cursor,
  limit,
}: {
  scope: ContactScope;
  /** The whole address, ignoring case. */
  email?: string;
  groupId?: string;
  /** The last id of the page before. */
  cursor?: string;
  limit: number;
}) {
  // One extra row tells whether there is a next page.
  const rows = await prisma.contact.findMany({
    where: {
      ...contactsWhere({ scope, groupIds: groupId ? [groupId] : undefined }),
      ...(email ? { email } : {}),
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    select: contactDetailSelect(scope),
    orderBy: { id: "asc" },
    take: limit + 1,
  });
  const page = rows.slice(0, limit);

  return {
    contacts: page.map((contact) => ({
      ...contact,
      groups: contact.groups.map(({ group }) => group),
    })),
    nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function getContact({
  scope,
  id,
}: {
  scope: ContactScope;
  id: string;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id, ...contactScopeWhere(scope) },
    select: contactDetailSelect(scope),
  });
  return (
    contact && {
      ...contact,
      groups: contact.groups.map(({ group }) => group),
    }
  );
}
