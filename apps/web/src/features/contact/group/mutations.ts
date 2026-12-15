import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { selectedContactsWhere } from "../data";
import type { ContactSelection } from "../schema";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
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
  const { count } = await tx.contactGroupMember.createMany({
    data: contacts.map(({ id }) => ({ groupId, contactId: id })),
    skipDuplicates: true,
  });
  return count;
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
  return prisma.$transaction(async (tx) => {
    const group = await tx.contactGroup.findFirst({
      where: { id: groupId, spaceId },
      select: { id: true },
    });
    if (!group) {
      return { ok: false, reason: "not_found" } as const;
    }
    const count = await addSelectedContacts(tx, {
      spaceId,
      groupId,
      selection,
    });
    return { ok: true, count } as const;
  });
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
