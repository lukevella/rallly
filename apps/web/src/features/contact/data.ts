import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import type { ContactDTO } from "./types";

const contactSelect = {
  id: true,
  email: true,
  name: true,
} as const;

/**
 * The contacts a search matches. Shared with bulk delete, so "select all"
 * deletes exactly what the list shows.
 */
export function contactsWhere({
  spaceId,
  query,
}: {
  spaceId: string;
  query?: string;
}) {
  return {
    spaceId,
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

export async function listContacts({
  spaceId,
  query,
  page,
  pageSize,
}: {
  spaceId: AuthorizedSpaceId;
  /** Matches any part of the name or the address, ignoring case. */
  query?: string;
  /** Counted from 1. */
  page: number;
  pageSize: number;
}) {
  const where = contactsWhere({ spaceId, query });
  // Taken before the count, so a contact the count missed is never older.
  const asOf = new Date();
  const [contacts, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: contactSelect,
      // The address is unique within the space, so the order is total and
      // pages never overlap.
      orderBy: [{ name: "asc" }, { email: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.contact.count({ where }),
  ]);

  return {
    contacts: contacts satisfies ContactDTO[],
    hasNextPage: page * pageSize < total,
    /** Contacts matching the search, across all pages. */
    total,
    /** When the list was read. */
    asOf,
  };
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
