import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { contactSourceSchema } from "./schema";
import type { ContactDTO, ContactSource } from "./types";

const contactSelect = {
  id: true,
  email: true,
  name: true,
  source: true,
  createdAt: true,
} as const;

function createContactDTO(contact: {
  id: string;
  email: string;
  name: string | null;
  source: string;
  createdAt: Date;
}): ContactDTO {
  return {
    ...contact,
    source: contactSourceSchema.parse(contact.source),
  };
}

/**
 * The contacts a search and source filter match. Shared with bulk delete, so
 * "select all" deletes exactly what the list shows.
 */
export function contactsWhere({
  spaceId,
  query,
  source,
}: {
  spaceId: string;
  query?: string;
  source?: ContactSource;
}) {
  return {
    spaceId,
    ...(source ? { source } : {}),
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
  source,
  page,
  pageSize,
}: {
  spaceId: AuthorizedSpaceId;
  /** Matches any part of the name or the address, ignoring case. */
  query?: string;
  /** Only contacts added this way. */
  source?: ContactSource;
  /** Counted from 1. */
  page: number;
  pageSize: number;
}) {
  const where = contactsWhere({ spaceId, query, source });
  // Taken before the count, so a contact the count missed is never older.
  const asOf = new Date();
  const [contacts, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: contactSelect,
      // Unnamed contacts sort after named ones. The address is unique within
      // the space, so the order is total and pages never overlap.
      orderBy: [{ name: { sort: "asc", nulls: "last" } }, { email: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.contact.count({ where }),
  ]);

  return {
    contacts: contacts.map(createContactDTO),
    hasNextPage: page * pageSize < total,
    /** Contacts matching the search and filter, across all pages. */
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
  const contact = await prisma.contact.findFirst({
    where: { id, spaceId },
    select: contactSelect,
  });

  return contact ? createContactDTO(contact) : null;
}
