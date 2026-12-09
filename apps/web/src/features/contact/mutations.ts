import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { contactsWhere } from "./data";
import type { DeleteContactsInput } from "./schema";
import type { ContactSource } from "./types";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

export async function createContact({
  spaceId,
  email,
  name,
  source,
  createdById,
}: {
  spaceId: string;
  email: string;
  name: string;
  source: ContactSource;
  createdById: string | null;
}) {
  try {
    // The unique (spaceId, email) index makes this atomic: a concurrent
    // duplicate fails instead of racing past an existence check.
    const contact = await prisma.contact.create({
      data: { spaceId, email, name, source, createdById },
      select: { id: true },
    });
    return { ok: true, contactId: contact.id } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "email_taken" } as const;
    }
    throw e;
  }
}

export async function updateContact({
  spaceId,
  id,
  email,
  name,
}: {
  spaceId: string;
  id: string;
  email: string;
  name: string;
}) {
  try {
    // Scoped by space in the where clause, so an id from another space
    // updates nothing.
    const { count } = await prisma.contact.updateMany({
      where: { id, spaceId },
      data: { email, name },
    });
    if (count === 0) {
      return { ok: false, reason: "not_found" } as const;
    }
    return { ok: true } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "email_taken" } as const;
    }
    throw e;
  }
}

export async function deleteContact({
  spaceId,
  id,
}: {
  spaceId: string;
  id: string;
}) {
  const { count } = await prisma.contact.deleteMany({
    where: { id, spaceId },
  });
  if (count === 0) {
    return { ok: false, reason: "not_found" } as const;
  }
  return { ok: true } as const;
}

class MoreThanConfirmedError extends Error {
  constructor(readonly count: number) {
    super("More contacts match than were confirmed");
  }
}

/**
 * Deletes ticked contacts, or everything matching a search. The cutoff
 * compares clocks of different servers, so it can let a late contact through:
 * deleting more than was confirmed rolls back and returns the real count to
 * confirm instead.
 */
export async function deleteContacts({
  spaceId,
  selection,
}: {
  spaceId: string;
  selection:
    | Omit<Extract<DeleteContactsInput, { mode: "some" }>, "spaceId">
    | Omit<Extract<DeleteContactsInput, { mode: "all" }>, "spaceId">;
}) {
  if (selection.mode === "some") {
    const { count } = await prisma.contact.deleteMany({
      where: { spaceId, id: { in: selection.ids } },
    });
    return { ok: true, count } as const;
  }

  try {
    const count = await prisma.$transaction(async (tx) => {
      const deleted = await tx.contact.deleteMany({
        where: {
          ...contactsWhere({ spaceId, query: selection.query }),
          id: { notIn: selection.excludedIds },
          // A contact added or edited since the list was read may never have
          // been on it, so it stays.
          updatedAt: { lte: selection.asOf },
        },
      });
      if (deleted.count > selection.confirmedCount) {
        throw new MoreThanConfirmedError(deleted.count);
      }
      return deleted.count;
    });
    return { ok: true, count } as const;
  } catch (e) {
    if (e instanceof MoreThanConfirmedError) {
      return { ok: false, reason: "count_changed", count: e.count } as const;
    }
    throw e;
  }
}

/**
 * Saves imported contacts. An address already in the space is left as it is:
 * an import never overwrites a name someone chose.
 */
export async function importContacts({
  spaceId,
  contacts,
  createdById,
}: {
  spaceId: string;
  contacts: { email: string; name: string }[];
  createdById: string | null;
}) {
  const source: ContactSource = "import";
  const { count } = await prisma.contact.createMany({
    data: contacts.map(({ email, name }) => ({
      spaceId,
      email,
      name,
      source,
      createdById,
    })),
    skipDuplicates: true,
  });
  return {
    ok: true,
    created: count,
    skipped: contacts.length - count,
  } as const;
}
