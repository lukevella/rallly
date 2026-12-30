import "server-only";

import { Data, Effect } from "effect";
import { txQuery } from "@/lib/effect/db";
import { selectedContactsWhere } from "./data";
import {
  insertContactGroup,
  joinContactGroup,
  requireContactGroup,
  withContactScope,
} from "./group/mutations";
import type { DeleteContactsInput } from "./schema";
import type { ContactMember, ContactScope, ContactSource } from "./types";
import { contactScopeWhere, creatorInScope } from "./utils";

/** The member sees no contact with this id: deleted already, or not theirs. */
export class ContactNotFoundError extends Data.TaggedError(
  "ContactNotFoundError",
) {}

/** Another contact the member sees already has this address. */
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

type Person = { email: string; name: string; source: ContactSource };

/**
 * Saves a person unless the scope has their address already: a contact keeps
 * the name someone gave them.
 */
const findOrCreateContact = Effect.fnUntraced(function* ({
  scope,
  person: { email, name, source },
}: {
  scope: ContactScope;
  person: Person;
}) {
  const existing = yield* txQuery((tx) =>
    tx.contact.findFirst({
      where: { ...contactScopeWhere(scope), email },
      select: { id: true },
    }),
  );
  if (existing) {
    return { contactId: existing.id, created: false };
  }
  const contact = yield* txQuery((tx) =>
    tx.contact.create({
      data: {
        spaceId: scope.spaceId,
        email,
        name,
        source,
        createdById: creatorInScope(scope),
      },
      select: { id: true },
    }),
  );
  return { contactId: contact.id, created: true };
});

/**
 * Creates a contact. When the address is a contact already they join the group
 * instead, and it fails with `ContactEmailTakenError` if that changes nothing.
 */
export const createContact = Effect.fn("contact.createContact")(function* ({
  spaceId,
  userId,
  groupId,
  ...person
}: ContactMember &
  Person & {
    /** A group the contact joins. */
    groupId?: string;
  }) {
  return yield* withContactScope({ spaceId, userId }, (scope) =>
    Effect.gen(function* () {
      if (groupId) {
        yield* requireContactGroup({ scope, groupId });
      }
      const { contactId, created } = yield* findOrCreateContact({
        scope,
        person,
      });
      const joined = groupId
        ? yield* joinContactGroup({ groupId, contactIds: [contactId] })
        : 0;
      if (!created && joined === 0) {
        return yield* new ContactEmailTakenError();
      }
      return { contactId, created };
    }),
  );
});

/**
 * Puts one person in a group, saving them as a contact unless they are one
 * already. `count` is 0 when they were in the group before.
 */
export const addPersonToContactGroup = Effect.fn(
  "contact.addPersonToContactGroup",
)(function* ({
  spaceId,
  userId,
  groupId,
  ...person
}: ContactMember & Person & { groupId: string }) {
  return yield* withContactScope({ spaceId, userId }, (scope) =>
    Effect.gen(function* () {
      yield* requireContactGroup({ scope, groupId });
      const { contactId, created } = yield* findOrCreateContact({
        scope,
        person,
      });
      const count = yield* joinContactGroup({
        groupId,
        contactIds: [contactId],
      });
      return { created, count };
    }),
  );
});

/**
 * Creates a group with one person in it, saving them as a contact unless they
 * are one already.
 */
export const createContactGroupWithPerson = Effect.fn(
  "contact.createContactGroupWithPerson",
)(function* ({
  spaceId,
  userId,
  groupName,
  ...person
}: ContactMember & Person & { groupName: string }) {
  return yield* withContactScope({ spaceId, userId }, (scope) =>
    Effect.gen(function* () {
      const group = yield* insertContactGroup({
        scope,
        name: groupName,
      });
      const { contactId, created } = yield* findOrCreateContact({
        scope,
        person,
      });
      const count = yield* joinContactGroup({
        groupId: group.id,
        contactIds: [contactId],
      });
      return { group, created, count };
    }),
  );
});

export const updateContact = Effect.fn("contact.updateContact")(function* ({
  id,
  email,
  name,
  ...member
}: ContactMember & {
  id: string;
  /** Left as it is when omitted, like the name. */
  email?: string;
  name?: string;
}) {
  yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      const contact = yield* txQuery((tx) =>
        tx.contact.findFirst({
          where: { id, ...contactScopeWhere(scope) },
          select: { id: true },
        }),
      );
      if (!contact) {
        return yield* new ContactNotFoundError();
      }
      if (email !== undefined) {
        const taken = yield* txQuery((tx) =>
          tx.contact.findFirst({
            where: { ...contactScopeWhere(scope), email, id: { not: id } },
            select: { id: true },
          }),
        );
        if (taken) {
          return yield* new ContactEmailTakenError();
        }
      }
      yield* txQuery((tx) =>
        tx.contact.update({ where: { id }, data: { email, name } }),
      );
    }),
  );
});

export const deleteContact = Effect.fn("contact.deleteContact")(function* ({
  id,
  ...member
}: ContactMember & { id: string }) {
  yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      const { count } = yield* txQuery((tx) =>
        tx.contact.deleteMany({ where: { id, ...contactScopeWhere(scope) } }),
      );
      if (count === 0) {
        return yield* new ContactNotFoundError();
      }
    }),
  );
});

/**
 * Deletes ticked contacts, or everything matching a search. The cutoff
 * compares clocks of different servers, so it can let a late contact through:
 * deleting more than was confirmed rolls back and fails with the real count
 * to confirm instead.
 */
export const deleteContacts = Effect.fn("contact.deleteContacts")(function* ({
  selection,
  ...member
}: ContactMember & {
  selection:
    | Omit<Extract<DeleteContactsInput, { mode: "some" }>, "spaceId">
    | Omit<Extract<DeleteContactsInput, { mode: "all" }>, "spaceId">;
}) {
  return yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      const { count } = yield* txQuery((tx) =>
        tx.contact.deleteMany({
          where: selectedContactsWhere({
            scope,
            selection,
          }),
        }),
      );
      if (selection.mode === "all" && count > selection.confirmedCount) {
        return yield* new ContactsCountChangedError({ count });
      }
      return { count };
    }),
  );
});

/**
 * Saves imported contacts. An address already in the scope is left as it is:
 * an import never overwrites a name someone chose. With a group, everyone in
 * the file joins it, including those who were contacts before; when they don't
 * all fit, nothing is imported.
 */
export const importContacts = Effect.fn("contact.importContacts")(function* ({
  contacts,
  groupId,
  ...member
}: ContactMember & {
  contacts: { email: string; name: string }[];
  groupId?: string;
}) {
  const source: ContactSource = "import";
  return yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      if (groupId) {
        yield* requireContactGroup({ scope, groupId });
      }

      const inFile = {
        ...contactScopeWhere(scope),
        email: { in: contacts.map(({ email }) => email) },
      };
      const existing = yield* txQuery((tx) =>
        tx.contact.findMany({ where: inFile, select: { email: true } }),
      );
      const known = new Set(existing.map(({ email }) => email.toLowerCase()));
      // Not left to the unique index, which allows repeats without a creator.
      const unknown = contacts.filter(({ email }) => {
        const key = email.toLowerCase();
        return !known.has(key) && known.add(key);
      });
      const { count: created } = yield* txQuery((tx) =>
        tx.contact.createMany({
          data: unknown.map(({ email, name }) => ({
            spaceId: scope.spaceId,
            email,
            name,
            source,
            createdById: creatorInScope(scope),
          })),
        }),
      );

      let addedToGroup = 0;
      if (groupId) {
        const imported = yield* txQuery((tx) =>
          tx.contact.findMany({ where: inFile, select: { id: true } }),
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
