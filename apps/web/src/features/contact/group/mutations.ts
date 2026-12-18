import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { Data, Effect } from "effect";
import { fromPrisma } from "@/lib/effect/db";
import { selectedContactsWhere } from "../data";
import type { ContactSelection } from "../schema";
import { CONTACT_GROUP_MAX_CONTACTS } from "./constants";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

/**
 * Joining would take the group past its limit. Thrown inside a transaction to
 * roll back whatever would have, then surfaced as the Effect's failure.
 */
export class ContactGroupFullError extends Data.TaggedError(
  "ContactGroupFullError",
) {}

/** No group in the space has this id: deleted already, or another space's. */
export class ContactGroupNotFoundError extends Data.TaggedError(
  "ContactGroupNotFoundError",
) {}

/** Another group in the space already has this name. */
export class ContactGroupNameTakenError extends Data.TaggedError(
  "ContactGroupNameTakenError",
) {}

/**
 * Runs an interactive transaction. A domain error thrown inside to roll it
 * back, one of `domainErrors`, fails the Effect as itself instead of as a
 * `DatabaseError`.
 */
function transaction<
  A,
  const DomainErrors extends ReadonlyArray<new (...args: never[]) => Error>,
>(
  fn: (tx: Prisma.TransactionClient) => Promise<A>,
  ...domainErrors: DomainErrors
) {
  return fromPrisma(() => prisma.$transaction(fn)).pipe(
    Effect.catchTag("DatabaseError", (error) =>
      Effect.fail(
        domainErrors.some((domainError) => error.cause instanceof domainError)
          ? (error.cause as InstanceType<DomainErrors[number]>)
          : error,
      ),
    ),
  );
}

/**
 * Locks a group until the transaction ends, so that contacts joining it at
 * the same time can't take it past its limit together. Throws
 * `ContactGroupNotFoundError` when it isn't in the space.
 *
 * Stays Promise based: it runs inside the caller's interactive transaction.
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
  if (groups.length === 0) {
    throw new ContactGroupNotFoundError();
  }
}

/**
 * Puts contacts in a group the transaction has locked or created. Returns how
 * many were not in it already. All of them join or, past the limit, none:
 * throws `ContactGroupFullError`.
 *
 * Stays Promise based: it runs inside the caller's interactive transaction.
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

export const createContactGroup = Effect.fn("contact.createContactGroup")(
  function* ({
    spaceId,
    name,
    selection,
  }: {
    spaceId: string;
    name: string;
    selection?: ContactSelection;
  }) {
    return yield* transaction(async (tx) => {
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
      return { group, count };
    }, ContactGroupFullError);
  },
  Effect.catchTag("DatabaseError", (error) =>
    Effect.fail(
      isUniqueViolation(error.cause) ? new ContactGroupNameTakenError() : error,
    ),
  ),
);

export const renameContactGroup = Effect.fn("contact.renameContactGroup")(
  function* ({
    spaceId,
    id,
    name,
  }: {
    spaceId: string;
    id: string;
    name: string;
  }) {
    const { count } = yield* fromPrisma(() =>
      prisma.contactGroup.updateMany({
        where: { id, spaceId },
        data: { name },
      }),
    );
    if (count === 0) {
      return yield* new ContactGroupNotFoundError();
    }
  },
  Effect.catchTag("DatabaseError", (error) =>
    Effect.fail(
      isUniqueViolation(error.cause) ? new ContactGroupNameTakenError() : error,
    ),
  ),
);

/** Deletes a group. Its contacts stay. */
export const deleteContactGroup = Effect.fn("contact.deleteContactGroup")(
  function* ({ spaceId, id }: { spaceId: string; id: string }) {
    const { count } = yield* fromPrisma(() =>
      prisma.contactGroup.deleteMany({
        where: { id, spaceId },
      }),
    );
    if (count === 0) {
      return yield* new ContactGroupNotFoundError();
    }
  },
);

/** `count` leaves out contacts who were in the group already. */
export const addContactsToGroup = Effect.fn("contact.addContactsToGroup")(
  function* ({
    spaceId,
    groupId,
    selection,
  }: {
    spaceId: string;
    groupId: string;
    selection: ContactSelection;
  }) {
    const count = yield* transaction(
      async (tx) => {
        await lockContactGroup(tx, { spaceId, groupId });
        return addSelectedContacts(tx, { spaceId, groupId, selection });
      },
      ContactGroupFullError,
      ContactGroupNotFoundError,
    );
    return { count };
  },
);

export const removeContactsFromGroup = Effect.fn(
  "contact.removeContactsFromGroup",
)(function* ({
  spaceId,
  groupId,
  selection,
}: {
  spaceId: string;
  groupId: string;
  selection: ContactSelection;
}) {
  const { count } = yield* fromPrisma(() =>
    prisma.contactGroupMember.deleteMany({
      where: {
        group: { id: groupId, spaceId },
        contact: selectedContactsWhere({ spaceId, selection }),
      },
    }),
  );
  return { count };
});
