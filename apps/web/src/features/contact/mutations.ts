import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { Data, Effect } from "effect";
import { fromPrisma } from "@/lib/effect/db";
import { selectedContactsWhere } from "./data";
import {
  ContactGroupFullError,
  ContactGroupNameTakenError,
  ContactGroupNotFoundError,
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
    async (tx) => {
      await lockContactGroup(tx, { spaceId, groupId });
      const contact = await tx.contact.findUnique({
        where: { spaceId_email: { spaceId, email } },
        select: { id: true },
      });
      const joined = contact
        ? await joinContactGroup(tx, { groupId, contactIds: [contact.id] })
        : 0;
      return contact && joined > 0 ? contact.id : null;
    },
    ContactGroupFullError,
    ContactGroupNotFoundError,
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
    async (tx) => {
      if (groupId) {
        await lockContactGroup(tx, { spaceId, groupId });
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
      return { contactId: contact.id, created: true };
    },
    ContactGroupFullError,
    ContactGroupNotFoundError,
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
export const addPersonToContactGroup = Effect.fn(
  "contact.addPersonToContactGroup",
)(function* ({ groupId, ...person }: Person & { groupId: string }) {
  return yield* transaction(
    async (tx) => {
      await lockContactGroup(tx, { spaceId: person.spaceId, groupId });
      return joinContactGroupAsPerson(tx, { groupId, person });
    },
    ContactGroupFullError,
    ContactGroupNotFoundError,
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
    return yield* transaction(async (tx) => {
      const group = await tx.contactGroup.create({
        data: { spaceId: person.spaceId, name: groupName },
        select: { id: true, name: true },
      });
      const joined = await joinContactGroupAsPerson(tx, {
        groupId: group.id,
        person,
      });
      return { group, ...joined };
    }, ContactGroupFullError);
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
    // Scoped by space in the where clause, so an id from another space
    // updates nothing.
    const { count } = yield* fromPrisma(() =>
      prisma.contact.updateMany({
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
  const { count } = yield* fromPrisma(() =>
    prisma.contact.deleteMany({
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
  if (selection.mode === "some") {
    const { count } = yield* fromPrisma(() =>
      prisma.contact.deleteMany({
        where: selectedContactsWhere({ spaceId, selection }),
      }),
    );
    return { count };
  }

  const count = yield* transaction(async (tx) => {
    const deleted = await tx.contact.deleteMany({
      where: selectedContactsWhere({ spaceId, selection }),
    });
    if (deleted.count > selection.confirmedCount) {
      throw new ContactsCountChangedError({ count: deleted.count });
    }
    return deleted.count;
  }, ContactsCountChangedError);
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
    async (tx) => {
      if (groupId) {
        await lockContactGroup(tx, { spaceId, groupId });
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
        created,
        skipped: contacts.length - created,
        addedToGroup,
      };
    },
    ContactGroupFullError,
    ContactGroupNotFoundError,
  );
});
