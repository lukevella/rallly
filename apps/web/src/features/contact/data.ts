import "server-only";

import { prisma } from "@rallly/database";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { contactSourceSchema } from "./schema";
import type { ContactDTO } from "./types";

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
}: {
  spaceId: AuthorizedSpaceId;
  /** Matches any part of the name or the address, ignoring case. */
  query?: string;
}) {
  const contacts = await prisma.contact.findMany({
    where: {
      spaceId,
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
    // Unnamed contacts sort after named ones, by address.
    orderBy: [{ name: { sort: "asc", nulls: "last" } }, { email: "asc" }],
  });

  return contacts.map(createContactDTO);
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
