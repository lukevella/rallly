import "server-only";

import { Prisma } from "@rallly/database";
import { Data, Effect } from "effect";
import {
  Database,
  fromPrisma,
  Transaction,
  transaction,
} from "@/lib/effect/db";
import { selectedContactsWhere } from "./data";
import {
  ContactGroupNameTakenError,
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

/** No contact in the space has this id: deleted already, or another space's. */
export class ContactNotFoundError extends Data.TaggedError(
  "ContactNotFoundError",
) {}

/** Another contact in the space already has this address. */
export class ContactEmailTakenError extends Data.TaggedError(
  "ContactEmailTakenError",
) {}

/**
 * More contacts matched a search than the user confirmed deleting. `count` is
 * the real number, for them to confirm instead.
 */
export class ContactsCountChangedError extends Data.TaggedError(
  "ContactsCountChangedError",
)<{ count: number }> {}

/**
 * Puts the contact who already has an address in a group, keeping the name
 * someone gave them.
 */
const addExistingContactToGroup = Effect.fnUntraced(function* ({
  spaceId,
  email,
  groupId,
}: {
  spaceId: string;
  email: string;
  groupId: string;
}) {
  const contactId = yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      yield* lockContactGroup({ spaceId, groupId });
      const contact = yield* fromPrisma(() =>
        tx.contact.findUnique({
          where: { spaceId_email: { spaceId, email } },
          select: { id: true },
        }),
      );
      const joined = contact
        ? yield* joinContactGroup({ groupId, contactIds: [contact.id] })
        : 0;
      return contact && joined > 0 ? contact.id : null;
    }),
  );
  if (!contactId) {
    return yield* new ContactEmailTakenError();
  }
  return { contactId, created: false };
});

export const createContact = Effect.fn("contact.createContact")(function* ({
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
  return yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      if (groupId) {
        yield* lockContactGroup({ spaceId, groupId });
      }
      // The unique (spaceId, email) index makes this atomic: a concurrent
      // duplicate fails instead of racing past an existence check.
      const contact = yield* fromPrisma(() =>
        tx.contact.create({
          data: { spaceId, email, name, source, createdById },
          select: { id: true },
        }),
      );
      if (groupId) {
        yield* joinContactGroup({ groupId, contactIds: [contact.id] });
      }
      return { contactId: contact.id, created: true };
    }),
  ).pipe(
    Effect.catchTag("DatabaseError", (error) =>
      Effect.gen(function* () {
        if (!isUniqueViolation(error.cause)) {
          return yield* error;
        }
        if (!groupId) {
          return yield* new ContactEmailTakenError();
        }
        return yield* addExistingContactToGroup({ spaceId, email, groupId });
      }),
    ),
  );
});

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
const joinContactGroupAsPerson = Effect.fnUntraced(function* ({
  groupId,
  person,
}: {
  groupId: string;
  person: Person;
}) {
  const tx = yield* Transaction;

  const { count: created } = yield* fromPrisma(() =>
    tx.contact.createMany({
      data: [person],
      skipDuplicates: true,
    }),
  );
  const { spaceId, email } = person;
  const contact = yield* fromPrisma(() =>
    tx.contact.findUniqueOrThrow({
      where: { spaceId_email: { spaceId, email } },
      select: { id: true },
    }),
  );
  const count = yield* joinContactGroup({
    groupId,
    contactIds: [contact.id],
  });
  return { created: created > 0, count };
});

/**
 * Puts one person in a group, saving them as a contact unless they are one
 * already. A contact keeps the name someone gave them.
 */
export const addPersonToContactGroup = Effect.fn(
  "contact.addPersonToContactGroup",
)(function* ({ groupId, ...person }: Person & { groupId: string }) {
  return yield* transaction(
    Effect.gen(function* () {
      yield* lockContactGroup({ spaceId: person.spaceId, groupId });
      return yield* joinContactGroupAsPerson({ groupId, person });
    }),
  );
});

/**
 * Creates a group with one person in it, saving them as a contact unless they
 * are one already. A contact keeps the name someone gave them.
 */
export const createContactGroupWithPerson = Effect.fn(
  "contact.createContactGroupWithPerson",
)(
  function* ({ groupName, ...person }: Person & { groupName: string }) {
    return yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        const group = yield* fromPrisma(() =>
          tx.contactGroup.create({
            data: { spaceId: person.spaceId, name: groupName },
            select: { id: true, name: true },
          }),
        );
        const joined = yield* joinContactGroupAsPerson({
          groupId: group.id,
          person,
        });
        return { group, ...joined };
      }),
    );
  },
  // Only the group's name can clash: a contact who exists is skipped.
  Effect.catchTag("DatabaseError", (error) =>
    Effect.fail(
      isUniqueViolation(error.cause) ? new ContactGroupNameTakenError() : error,
    ),
  ),
);

export const updateContact = Effect.fn("contact.updateContact")(
  function* ({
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
    const { client: db } = yield* Database;

    // Scoped by space in the where clause, so an id from another space
    // updates nothing.
    const { count } = yield* fromPrisma(() =>
      db.contact.updateMany({
        where: { id, spaceId },
        data: { email, name },
      }),
    );
    if (count === 0) {
      return yield* new ContactNotFoundError();
    }
  },
  Effect.catchTag("DatabaseError", (error) =>
    Effect.fail(
      isUniqueViolation(error.cause) ? new ContactEmailTakenError() : error,
    ),
  ),
);

export const deleteContact = Effect.fn("contact.deleteContact")(function* ({
  spaceId,
  id,
}: {
  spaceId: string;
  id: string;
}) {
  const { client: db } = yield* Database;

  const { count } = yield* fromPrisma(() =>
    db.contact.deleteMany({
      where: { id, spaceId },
    }),
  );
  if (count === 0) {
    return yield* new ContactNotFoundError();
  }
});

/**
 * Deletes ticked contacts, or everything matching a search. The cutoff
 * compares clocks of different servers, so it can let a late contact through:
 * deleting more than was confirmed rolls back and fails with the real count
 * to confirm instead.
 */
export const deleteContacts = Effect.fn("contact.deleteContacts")(function* ({
  spaceId,
  selection,
}: {
  spaceId: string;
  selection:
    | Omit<Extract<DeleteContactsInput, { mode: "some" }>, "spaceId">
    | Omit<Extract<DeleteContactsInput, { mode: "all" }>, "spaceId">;
}) {
  const { client: db } = yield* Database;

  if (selection.mode === "some") {
    const { count } = yield* fromPrisma(() =>
      db.contact.deleteMany({
        where: selectedContactsWhere({ spaceId, selection }),
      }),
    );
    return { count };
  }

  const count = yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      const deleted = yield* fromPrisma(() =>
        tx.contact.deleteMany({
          where: selectedContactsWhere({ spaceId, selection }),
        }),
      );
      if (deleted.count > selection.confirmedCount) {
        return yield* new ContactsCountChangedError({ count: deleted.count });
      }
      return deleted.count;
    }),
  );
  return { count };
});

/**
 * Saves imported contacts. An address already in the space is left as it is:
 * an import never overwrites a name someone chose. With a group, everyone in
 * the file joins it, including those who were contacts before; when they don't
 * all fit, nothing is imported.
 */
export const importContacts = Effect.fn("contact.importContacts")(function* ({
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
  return yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      if (groupId) {
        yield* lockContactGroup({ spaceId, groupId });
      }

      const { count: created } = yield* fromPrisma(() =>
        tx.contact.createMany({
          data: contacts.map(({ email, name }) => ({
            spaceId,
            email,
            name,
            source,
            createdById,
          })),
          skipDuplicates: true,
        }),
      );

      let addedToGroup = 0;
      if (groupId) {
        const imported = yield* fromPrisma(() =>
          tx.contact.findMany({
            where: {
              spaceId,
              email: { in: contacts.map(({ email }) => email) },
            },
            select: { id: true },
          }),
        );
        addedToGroup = yield* joinContactGroup({
          groupId,
          contactIds: imported.map(({ id }) => id),
        });
      }

      return {
        created,
        skipped: contacts.length - created,
        addedToGroup,
      };
    }),
  );
});
