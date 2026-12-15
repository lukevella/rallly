import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { selectedContactsWhere } from "../data";
import type { ContactSelection } from "../schema";
import { CONTACT_GROUP_MAX_CONTACTS } from "./constants";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

/** Thrown to roll back whatever would have taken a group past its limit. */
export class ContactGroupFullError extends Error {
  constructor() {
    super("The group would have too many contacts");
  }
}

/**
 * Locks a group until the transaction ends, so that contacts joining it at
 * the same time can't take it past its limit together. False when it isn't in
 * the space.
 */
export async function lockContactGroup(
  tx: Prisma.TransactionClient,
  { spaceId, groupId }: { spaceId: string; groupId: string },
) {
  const groups = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM contact_groups
    WHERE id = ${groupId} AND space_id = ${spaceId}
    FOR UPDATE
  `;
  return groups.length > 0;
}

/**
 * Puts contacts in a group the transaction has locked or created. Returns how
 * many were not in it already. All of them join or, past the limit, none.
 */
export async function joinContactGroup(
  tx: Prisma.TransactionClient,
  { groupId, contactIds }: { groupId: string; contactIds: string[] },
) {
  const { count } = await tx.contactGroupMember.createMany({
    data: contactIds.map((contactId) => ({ groupId, contactId })),
    skipDuplicates: true,
  });
  if (count > 0) {
    const size = await tx.contactGroupMember.count({ where: { groupId } });
    if (size > CONTACT_GROUP_MAX_CONTACTS) {
      throw new ContactGroupFullError();
    }
  }
  return count;
}

async function addSelectedContacts(
  tx: Prisma.TransactionClient,
  {
    spaceId,
    groupId,
    selection,
  }: { spaceId: string; groupId: string; selection: ContactSelection },
) {
  const contacts = await tx.contact.findMany({
    where: selectedContactsWhere({ spaceId, selection }),
    select: { id: true },
  });
  return joinContactGroup(tx, {
    groupId,
    contactIds: contacts.map(({ id }) => id),
  });
}

export async function createContactGroup({
  spaceId,
  name,
  selection,
}: {
  spaceId: string;
  name: string;
  selection?: ContactSelection;
}) {
  try {
    return await prisma.$transaction(async (tx) => {
      const group = await tx.contactGroup.create({
        data: { spaceId, name },
        select: { id: true, name: true },
      });
      const count = selection
        ? await addSelectedContacts(tx, {
            spaceId,
            groupId: group.id,
            selection,
          })
        : 0;
      return { ok: true, group, count } as const;
    });
  } catch (e) {
    if (e instanceof ContactGroupFullError) {
      return { ok: false, reason: "group_full" } as const;
    }
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "name_taken" } as const;
    }
    throw e;
  }
}

export async function renameContactGroup({
  spaceId,
  id,
  name,
}: {
  spaceId: string;
  id: string;
  name: string;
}) {
  try {
    const { count } = await prisma.contactGroup.updateMany({
      where: { id, spaceId },
      data: { name },
    });
    if (count === 0) {
      return { ok: false, reason: "not_found" } as const;
    }
    return { ok: true } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "name_taken" } as const;
    }
    throw e;
  }
}

/** Deletes a group. Its contacts stay. */
export async function deleteContactGroup({
  spaceId,
  id,
}: {
  spaceId: string;
  id: string;
}) {
  const { count } = await prisma.contactGroup.deleteMany({
    where: { id, spaceId },
  });
  if (count === 0) {
    return { ok: false, reason: "not_found" } as const;
  }
  return { ok: true } as const;
}

/** `count` leaves out contacts who were in the group already. */
export async function addContactsToGroup({
  spaceId,
  groupId,
  selection,
}: {
  spaceId: string;
  groupId: string;
  selection: ContactSelection;
}) {
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await lockContactGroup(tx, { spaceId, groupId }))) {
        return { ok: false, reason: "not_found" } as const;
      }
      const count = await addSelectedContacts(tx, {
        spaceId,
        groupId,
        selection,
      });
      return { ok: true, count } as const;
    });
  } catch (e) {
    if (e instanceof ContactGroupFullError) {
      return { ok: false, reason: "group_full" } as const;
    }
    throw e;
  }
}

export async function removeContactsFromGroup({
  spaceId,
  groupId,
  selection,
}: {
  spaceId: string;
  groupId: string;
  selection: ContactSelection;
}) {
  const { count } = await prisma.contactGroupMember.deleteMany({
    where: {
      group: { id: groupId, spaceId },
      contact: selectedContactsWhere({ spaceId, selection }),
    },
  });
  return { ok: true, count } as const;
}
