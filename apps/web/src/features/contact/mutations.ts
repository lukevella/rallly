import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { selectedContactsWhere } from "./data";
import {
  ContactGroupFullError,
  joinContactGroup,
  lockContactGroup,
} from "./group/mutations";
import type { DeleteContactsInput } from "./schema";
import type { ContactSource } from "./types";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

/**
 * Puts the contact who already has an address in a group, keeping the name
 * someone gave them.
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
  return prisma.$transaction(async (tx) => {
    if (!(await lockContactGroup(tx, { spaceId, groupId }))) {
      return { ok: false, reason: "group_not_found" } as const;
    }
    const contact = await tx.contact.findUnique({
      where: { spaceId_email: { spaceId, email } },
      select: { id: true },
    });
    const joined = contact
      ? await joinContactGroup(tx, { groupId, contactIds: [contact.id] })
      : 0;
    if (!contact || joined === 0) {
      return { ok: false, reason: "email_taken" } as const;
    }
    return { ok: true, contactId: contact.id, created: false } as const;
  });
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
  try {
    try {
      return await prisma.$transaction(async (tx) => {
        if (groupId && !(await lockContactGroup(tx, { spaceId, groupId }))) {
          return { ok: false, reason: "group_not_found" } as const;
        }
        // The unique (spaceId, email) index makes this atomic: a concurrent
        // duplicate fails instead of racing past an existence check.
        const contact = await tx.contact.create({
          data: { spaceId, email, name, source, createdById },
          select: { id: true },
        });
        if (groupId) {
          await joinContactGroup(tx, { groupId, contactIds: [contact.id] });
        }
        return { ok: true, contactId: contact.id, created: true } as const;
      });
    } catch (e) {
      if (!isUniqueViolation(e)) {
        throw e;
      }
      return groupId
        ? await addExistingContactToGroup({ spaceId, email, groupId })
        : ({ ok: false, reason: "email_taken" } as const);
    }
  } catch (e) {
    if (e instanceof ContactGroupFullError) {
      return { ok: false, reason: "group_full" } as const;
    }
    throw e;
  }
}

type Person = {
  spaceId: string;
  email: string;
  name: string;
  source: ContactSource;
  createdById: string | null;
};

/**
 * Puts a person in a group the transaction has locked or created, saving them
 * as a contact unless they are one already. `count` is 0 when they were in the
 * group before.
 */
async function joinContactGroupAsPerson(
  tx: Prisma.TransactionClient,
  { groupId, person }: { groupId: string; person: Person },
) {
  const { count: created } = await tx.contact.createMany({
    data: [person],
    skipDuplicates: true,
  });
  const { spaceId, email } = person;
  const contact = await tx.contact.findUniqueOrThrow({
    where: { spaceId_email: { spaceId, email } },
    select: { id: true },
  });
  const count = await joinContactGroup(tx, {
    groupId,
    contactIds: [contact.id],
  });
  return { created: created > 0, count };
}

/**
 * Puts one person in a group, saving them as a contact unless they are one
 * already. A contact keeps the name someone gave them.
 */
export async function addPersonToContactGroup({
  groupId,
  ...person
}: Person & { groupId: string }) {
  try {
    return await prisma.$transaction(async (tx) => {
      const { spaceId } = person;
      if (!(await lockContactGroup(tx, { spaceId, groupId }))) {
        return { ok: false, reason: "group_not_found" } as const;
      }
      const joined = await joinContactGroupAsPerson(tx, { groupId, person });
      return { ok: true, ...joined } as const;
    });
  } catch (e) {
    if (e instanceof ContactGroupFullError) {
      return { ok: false, reason: "group_full" } as const;
    }
    throw e;
  }
}

/**
 * Creates a group with one person in it, saving them as a contact unless they
 * are one already. A contact keeps the name someone gave them.
 */
export async function createContactGroupWithPerson({
  groupName,
  ...person
}: Person & { groupName: string }) {
  try {
    return await prisma.$transaction(async (tx) => {
      const group = await tx.contactGroup.create({
        data: { spaceId: person.spaceId, name: groupName },
        select: { id: true, name: true },
      });
      const joined = await joinContactGroupAsPerson(tx, {
        groupId: group.id,
        person,
      });
      return { ok: true, group, ...joined } as const;
    });
  } catch (e) {
    // Only the group's name can clash: a contact who exists is skipped.
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "name_taken" } as const;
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
 * the file joins it, including those who were contacts before; when they don't
 * all fit, nothing is imported.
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
  try {
    return await prisma.$transaction(async (tx) => {
      if (groupId && !(await lockContactGroup(tx, { spaceId, groupId }))) {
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
          where: {
            spaceId,
            email: { in: contacts.map(({ email }) => email) },
          },
          select: { id: true },
        });
        addedToGroup = await joinContactGroup(tx, {
          groupId,
          contactIds: imported.map(({ id }) => id),
        });
      }

      return {
        ok: true,
        created,
        skipped: contacts.length - created,
        addedToGroup,
      } as const;
    });
  } catch (e) {
    if (e instanceof ContactGroupFullError) {
      return { ok: false, reason: "group_full" } as const;
    }
    throw e;
  }
}
