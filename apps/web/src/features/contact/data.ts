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
  // One extra row says whether there is a next page without a count.
  const contacts = await prisma.contact.findMany({
    where: {
      spaceId,
      ...(source ? { source } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: contactSelect,
    // Unnamed contacts sort after named ones. The address is unique within
    // the space, so the order is total and pages never overlap.
    orderBy: [{ name: { sort: "asc", nulls: "last" } }, { email: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  });

  return {
    contacts: contacts.slice(0, pageSize).map(createContactDTO),
    hasNextPage: contacts.length > pageSize,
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
