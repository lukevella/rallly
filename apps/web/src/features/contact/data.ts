import "server-only";

import type { Prisma } from "@rallly/database";
import { prisma } from "@rallly/database";
import {
  getActiveSpaceForUser,
  listSpacesForUser,
} from "@/features/space/data";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { AppError } from "@/lib/errors/app-error";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import type { ContactSelection } from "./schema";
import type { ContactListItem } from "./types";
import { canUseContacts } from "./utils";

/**
 * The UI never offers contacts where they aren't available, so a failed gate
 * is unexpected and throws for the global error handler.
 */
export function assertContactsAvailable(space: {
  shared: boolean;
  memberCount: number;
}) {
  if (!isFeatureEnabled("contacts") || !canUseContacts(space)) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Contacts are not available in this space",
    });
  }
}

/** The active space, for actions, which can use contacts. */
export async function getContactsSpaceForUser(userId: string) {
  const space = await getActiveSpaceForUser(userId);

  if (!space) {
    throw new AppError({ code: "NOT_FOUND", message: "Space not found" });
  }

  assertContactsAvailable(space);

  return space;
}

/**
 * One of the user's spaces, or null where contacts aren't offered to them.
 * For content that belongs to a space which may not be the active one.
 */
export async function findContactsSpace({
  spaceId,
  userId,
}: {
  spaceId: string;
  userId: string;
}) {
  if (!isFeatureEnabled("contacts")) {
    return null;
  }
  const spaces = await listSpacesForUser(userId);
  const space = spaces.find(({ id }) => id === spaceId);
  return space && canUseContacts(space) ? space : null;
}

const contactSelect = {
  id: true,
  email: true,
  name: true,
} as const;

/** The contacts a search and group filter match. */
function contactsWhere({
  spaceId,
  query,
  groupIds,
  joinedBy,
}: {
  spaceId: string;
  query?: string;
  groupIds?: string[];
  /** Leaves out contacts who joined the groups later. */
  joinedBy?: Date;
}): Prisma.ContactWhereInput {
  return {
    spaceId,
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
 * the group since then may never have been on it, so it is left out.
 */
export function selectedContactsWhere({
  spaceId,
  selection,
}: {
  spaceId: string;
  selection: ContactSelection;
}): Prisma.ContactWhereInput {
  if (selection.mode === "some") {
    return { spaceId, id: { in: selection.ids } };
  }
  return {
    ...contactsWhere({
      spaceId,
      query: selection.query,
      groupIds: selection.groupIds,
      joinedBy: selection.asOf,
    }),
    id: { notIn: selection.excludedIds },
    updatedAt: { lte: selection.asOf },
  };
}

export async function listContacts({
  spaceId,
  query,
  groupIds,
  page,
  pageSize,
}: {
  spaceId: AuthorizedSpaceId;
  /** Matches any part of the name or the address, ignoring case. */
  query?: string;
  /** Only contacts in at least one of these groups. */
  groupIds?: string[];
  /** Counted from 1. */
  page: number;
  pageSize: number;
}) {
  const where = contactsWhere({ spaceId, query, groupIds });
  // Taken before the count, so a contact the count missed is never older.
  const asOf = new Date();
  const [contacts, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: {
        ...contactSelect,
        groups: {
          select: { group: { select: { id: true, name: true } } },
          orderBy: { group: { name: "asc" } },
        },
      },
      // The address is unique within the space, so the order is total and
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
  };
}

/** The contacts matching a search, up to a limit. */
export async function searchContacts({
  spaceId,
  query,
  limit,
}: {
  spaceId: AuthorizedSpaceId;
  /** Escaped for LIKE. Matches any part of the name or the address. */
  query: string;
  limit: number;
}) {
  return prisma.contact.findMany({
    where: contactsWhere({ spaceId, query }),
    select: contactSelect,
    orderBy: [{ name: "asc" }, { email: "asc" }],
    take: limit,
  });
}

/** The contacts who have one of these addresses, ignoring case. */
export async function listContactsByEmail({
  spaceId,
  emails,
}: {
  spaceId: AuthorizedSpaceId;
  emails: string[];
}) {
  return prisma.contact.findMany({
    where: { spaceId, email: { in: emails } },
    select: contactSelect,
  });
}

export async function hasContacts({ spaceId }: { spaceId: AuthorizedSpaceId }) {
  const contact = await prisma.contact.findFirst({
    where: { spaceId },
    select: { id: true },
  });
  return contact !== null;
}

export async function getContact({
  spaceId,
  id,
}: {
  spaceId: AuthorizedSpaceId;
  id: string;
}) {
  return prisma.contact.findFirst({
    where: { id, spaceId },
    select: contactSelect,
  });
}
