import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { selectedContactsWhere } from "./data";
import type { DeleteContactsInput } from "./schema";
import type { ContactSource } from "./types";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

async function isGroupInSpace(
  tx: Prisma.TransactionClient,
  { spaceId, groupId }: { spaceId: string; groupId: string },
) {
  const group = await tx.contactGroup.findFirst({
    where: { id: groupId, spaceId },
    select: { id: true },
  });
  return group !== null;
}

/**
 * Puts the contact who already has an address in a group, keeping the name
 * someone gave them. Null when they were in it already.
 */
async function addExistingContactToGroup({
  spaceId,
  email,
  groupId,
}: {
  spaceId: string;
  email: string;
  groupId: string;
}) {
  const contact = await prisma.contact.findUnique({
    where: { spaceId_email: { spaceId, email } },
    select: { id: true },
  });
  if (!contact) {
    return null;
  }
  const { count } = await prisma.contactGroupMember.createMany({
    data: [{ groupId, contactId: contact.id }],
    skipDuplicates: true,
  });
  return count > 0 ? contact : null;
}

export async function createContact({
  spaceId,
  email,
  name,
  source,
  createdById,
  groupId,
}: {
  spaceId: string;
  email: string;
  name: string;
  source: ContactSource;
  createdById: string | null;
  /** A group the contact joins. */
  groupId?: string;
}) {
  if (groupId && !(await isGroupInSpace(prisma, { spaceId, groupId }))) {
    return { ok: false, reason: "group_not_found" } as const;
  }

  try {
    // The unique (spaceId, email) index makes this atomic: a concurrent
    // duplicate fails instead of racing past an existence check.
    const contact = await prisma.contact.create({
      data: {
        spaceId,
        email,
        name,
        source,
        createdById,
        groups: groupId ? { create: { groupId } } : undefined,
      },
      select: { id: true },
    });
    return { ok: true, contactId: contact.id, created: true } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      const existing = groupId
        ? await addExistingContactToGroup({ spaceId, email, groupId })
        : null;
      if (existing) {
        return { ok: true, contactId: existing.id, created: false } as const;
      }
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
      where: selectedContactsWhere({ spaceId, selection }),
    });
    return { ok: true, count } as const;
  }

  try {
    const count = await prisma.$transaction(async (tx) => {
      const deleted = await tx.contact.deleteMany({
        where: selectedContactsWhere({ spaceId, selection }),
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
 * an import never overwrites a name someone chose. With a group, everyone in
 * the file joins it, including those who were contacts before.
 */
export async function importContacts({
  spaceId,
  contacts,
  createdById,
  groupId,
}: {
  spaceId: string;
  contacts: { email: string; name: string }[];
  createdById: string | null;
  groupId?: string;
}) {
  const source: ContactSource = "import";
  return prisma.$transaction(async (tx) => {
    if (groupId && !(await isGroupInSpace(tx, { spaceId, groupId }))) {
      return { ok: false, reason: "group_not_found" } as const;
    }

    const { count: created } = await tx.contact.createMany({
      data: contacts.map(({ email, name }) => ({
        spaceId,
        email,
        name,
        source,
        createdById,
      })),
      skipDuplicates: true,
    });

    let addedToGroup = 0;
    if (groupId) {
      const imported = await tx.contact.findMany({
        where: { spaceId, email: { in: contacts.map(({ email }) => email) } },
        select: { id: true },
      });
      const joined = await tx.contactGroupMember.createMany({
        data: imported.map(({ id }) => ({ groupId, contactId: id })),
        skipDuplicates: true,
      });
      addedToGroup = joined.count;
    }

    return {
      ok: true,
      created,
      skipped: contacts.length - created,
      addedToGroup,
    } as const;
  });
}
