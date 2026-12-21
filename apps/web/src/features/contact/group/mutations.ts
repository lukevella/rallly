import "server-only";

import { Prisma } from "@rallly/database";
import { Data, Effect } from "effect";
import {
  Database,
  fromPrisma,
  Transaction,
  transaction,
} from "@/lib/effect/db";
import { selectedContactsWhere } from "../data";
import type { ContactSelection } from "../schema";
import { CONTACT_GROUP_MAX_CONTACTS } from "./constants";

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

/**
 * Joining would take the group past its limit. Fails the transaction, so
 * whatever would have joined rolls back.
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
 * Locks a group until the transaction ends, so that contacts joining it at
 * the same time can't take it past its limit together. Fails with
 * `ContactGroupNotFoundError` when it isn't in the space.
 */
export const lockContactGroup = Effect.fn("contact.lockContactGroup")(
  function* ({ spaceId, groupId }: { spaceId: string; groupId: string }) {
    const tx = yield* Transaction;

    const groups = yield* fromPrisma(
      () => tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM contact_groups
        WHERE id = ${groupId} AND space_id = ${spaceId}
        FOR UPDATE
      `,
    );
    if (groups.length === 0) {
      return yield* new ContactGroupNotFoundError();
    }
  },
);

/**
 * Puts contacts in a group the transaction has locked or created. Returns how
 * many were not in it already. All of them join or, past the limit, none:
 * fails with `ContactGroupFullError`.
 */
export const joinContactGroup = Effect.fn("contact.joinContactGroup")(
  function* ({
    groupId,
    contactIds,
  }: {
    groupId: string;
    contactIds: string[];
  }) {
    const tx = yield* Transaction;

    const { count } = yield* fromPrisma(() =>
      tx.contactGroupMember.createMany({
        data: contactIds.map((contactId) => ({ groupId, contactId })),
        skipDuplicates: true,
      }),
    );
    if (count > 0) {
      const size = yield* fromPrisma(() =>
        tx.contactGroupMember.count({ where: { groupId } }),
      );
      if (size > CONTACT_GROUP_MAX_CONTACTS) {
        return yield* new ContactGroupFullError();
      }
    }
    return count;
  },
);

const addSelectedContacts = Effect.fnUntraced(function* ({
  spaceId,
  groupId,
  selection,
}: {
  spaceId: string;
  groupId: string;
  selection: ContactSelection;
}) {
  const tx = yield* Transaction;

  const contacts = yield* fromPrisma(() =>
    tx.contact.findMany({
      where: selectedContactsWhere({ spaceId, selection }),
      select: { id: true },
    }),
  );
  return yield* joinContactGroup({
    groupId,
    contactIds: contacts.map(({ id }) => id),
  });
});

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
    return yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        const group = yield* fromPrisma(() =>
          tx.contactGroup.create({
            data: { spaceId, name },
            select: { id: true, name: true },
          }),
        );
        const count = selection
          ? yield* addSelectedContacts({
              spaceId,
              groupId: group.id,
              selection,
            })
          : 0;
        return { group, count };
      }),
    );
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
    const { client: db } = yield* Database;

    const { count } = yield* fromPrisma(() =>
      db.contactGroup.updateMany({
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
    const { client: db } = yield* Database;

    const { count } = yield* fromPrisma(() =>
      db.contactGroup.deleteMany({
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
      Effect.gen(function* () {
        yield* lockContactGroup({ spaceId, groupId });
        return yield* addSelectedContacts({ spaceId, groupId, selection });
      }),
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
  const { client: db } = yield* Database;

  const { count } = yield* fromPrisma(() =>
    db.contactGroupMember.deleteMany({
      where: {
        group: { id: groupId, spaceId },
        contact: selectedContactsWhere({ spaceId, selection }),
      },
    }),
  );
  return { count };
});
