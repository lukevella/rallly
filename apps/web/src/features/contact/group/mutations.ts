import "server-only";

import { Data, Effect } from "effect";
import { lockSpaceContacts } from "@/features/contact-ownership/mutations";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { lockMembership } from "@/features/space/member/mutations";
import { isSpaceShared } from "@/features/space/utils";
import { fromPrisma, transaction, txQuery } from "@/lib/effect/db";
import { createContactScope, selectedContactsWhere } from "../data";
import type { ContactSelection } from "../schema";
import type { ContactMember, ContactScope } from "../types";
import { contactScopeWhere, creatorInScope } from "../utils";
import { CONTACT_GROUP_MAX_CONTACTS } from "./constants";

/**
 * Joining would take the group past its limit. Fails the transaction, so
 * whatever would have joined rolls back.
 */
export class ContactGroupFullError extends Data.TaggedError(
  "ContactGroupFullError",
) {}

/** The member sees no group with this id: deleted already, or not theirs. */
export class ContactGroupNotFoundError extends Data.TaggedError(
  "ContactGroupNotFoundError",
) {}

/** Another group the member sees already has this name. */
export class ContactGroupNameTakenError extends Data.TaggedError(
  "ContactGroupNameTakenError",
) {}

/** Some of the ids are not contacts the member sees. */
export class UnknownContactError extends Data.TaggedError(
  "UnknownContactError",
) {}

/** The group is the member's, but has no contact with this id. */
export class ContactNotInGroupError extends Data.TaggedError(
  "ContactNotInGroupError",
) {}

/**
 * Runs a write to a member's contacts and groups in a transaction that holds
 * the space's lock. The scope is resolved under the lock, so turning
 * collaboration on or off can't come between it and the write. Fails with
 * `NotSpaceMemberError` when the member has left since.
 */
export const withContactScope = Effect.fn("contact.withContactScope")(
  function* <A, E, R>(
    { spaceId, userId }: ContactMember,
    write: (scope: ContactScope) => Effect.Effect<A, E, R>,
  ) {
    const policy = yield* fromPrisma(() => getInstancePolicy());
    return yield* transaction(
      Effect.gen(function* () {
        // First, as when the account is deleted, so the two can't deadlock.
        // Adding a contact would otherwise lock it last, for the foreign key.
        yield* txQuery(
          (tx) =>
            tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR KEY SHARE`,
        );
        const space = yield* lockSpaceContacts({ spaceId });
        yield* lockMembership({ spaceId, userId });
        return yield* write(
          createContactScope({
            space: {
              id: spaceId,
              ownerId: space.ownerId,
              shared: isSpaceShared({ space, policy }),
            },
            userId,
          }),
        );
      }),
    );
  },
);

/** Fails with `ContactGroupNotFoundError` when the group isn't in the scope. */
export const requireContactGroup = Effect.fn("contact.requireContactGroup")(
  function* ({ scope, groupId }: { scope: ContactScope; groupId: string }) {
    const group = yield* txQuery((tx) =>
      tx.contactGroup.findFirst({
        where: { id: groupId, ...contactScopeWhere(scope) },
        select: { id: true },
      }),
    );
    if (!group) {
      return yield* new ContactGroupNotFoundError();
    }
  },
);

/**
 * Creates a group. Fails with `ContactGroupNameTakenError` when another group
 * in the scope has the name.
 */
export const insertContactGroup = Effect.fn("contact.insertContactGroup")(
  function* ({ scope, name }: { scope: ContactScope; name: string }) {
    yield* requireFreeGroupName({ scope, name });
    return yield* txQuery((tx) =>
      tx.contactGroup.create({
        data: {
          spaceId: scope.spaceId,
          name,
          createdById: creatorInScope(scope),
        },
        select: { id: true, name: true },
      }),
    );
  },
);

const requireFreeGroupName = Effect.fnUntraced(function* ({
  scope,
  name,
  exceptId,
}: {
  scope: ContactScope;
  name: string;
  exceptId?: string;
}) {
  const taken = yield* txQuery((tx) =>
    tx.contactGroup.findFirst({
      where: { ...contactScopeWhere(scope), name, id: { not: exceptId } },
      select: { id: true },
    }),
  );
  if (taken) {
    return yield* new ContactGroupNameTakenError();
  }
});

/**
 * Puts contacts in a group in the scope. Returns how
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
    const { count } = yield* txQuery((tx) =>
      tx.contactGroupMember.createMany({
        data: contactIds.map((contactId) => ({ groupId, contactId })),
        skipDuplicates: true,
      }),
    );
    if (count > 0) {
      const size = yield* txQuery((tx) =>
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
  scope,
  groupId,
  selection,
}: {
  scope: ContactScope;
  groupId: string;
  selection: ContactSelection;
}) {
  const contacts = yield* txQuery((tx) =>
    tx.contact.findMany({
      where: selectedContactsWhere({ scope, selection }),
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
    name,
    selection,
    ...member
  }: ContactMember & { name: string; selection?: ContactSelection }) {
    return yield* withContactScope(member, (scope) =>
      Effect.gen(function* () {
        const group = yield* insertContactGroup({
          scope,
          name,
        });
        const count = selection
          ? yield* addSelectedContacts({
              scope,
              groupId: group.id,
              selection,
            })
          : 0;
        return { group, count };
      }),
    );
  },
);

export const renameContactGroup = Effect.fn("contact.renameContactGroup")(
  function* ({
    id,
    name,
    ...member
  }: ContactMember & { id: string; name: string }) {
    yield* withContactScope(member, (scope) =>
      Effect.gen(function* () {
        yield* requireContactGroup({ scope, groupId: id });
        yield* requireFreeGroupName({ scope, name, exceptId: id });
        yield* txQuery((tx) =>
          tx.contactGroup.update({ where: { id }, data: { name } }),
        );
      }),
    );
  },
);

/** Deletes a group. Its contacts stay. */
export const deleteContactGroup = Effect.fn("contact.deleteContactGroup")(
  function* ({ id, ...member }: ContactMember & { id: string }) {
    yield* withContactScope(member, (scope) =>
      Effect.gen(function* () {
        const { count } = yield* txQuery((tx) =>
          tx.contactGroup.deleteMany({
            where: { id, ...contactScopeWhere(scope) },
          }),
        );
        if (count === 0) {
          return yield* new ContactGroupNotFoundError();
        }
      }),
    );
  },
);

/** `count` leaves out contacts who were in the group already. */
export const addContactsToGroup = Effect.fn("contact.addContactsToGroup")(
  function* ({
    groupId,
    selection,
    ...member
  }: ContactMember & { groupId: string; selection: ContactSelection }) {
    const count = yield* withContactScope(member, (scope) =>
      Effect.gen(function* () {
        yield* requireContactGroup({ scope, groupId });
        return yield* addSelectedContacts({
          scope,
          groupId,
          selection,
        });
      }),
    );
    return { count };
  },
);

export const removeContactsFromGroup = Effect.fn(
  "contact.removeContactsFromGroup",
)(function* ({
  groupId,
  selection,
  ...member
}: ContactMember & { groupId: string; selection: ContactSelection }) {
  const { count } = yield* withContactScope(member, (scope) =>
    txQuery((tx) =>
      tx.contactGroupMember.deleteMany({
        where: {
          group: { id: groupId, ...contactScopeWhere(scope) },
          contact: selectedContactsWhere({
            scope,
            selection,
          }),
        },
      }),
    ),
  );
  return { count };
});

/**
 * Puts exactly these contacts in a group, or none of them. Unlike a selection,
 * which leaves out contacts deleted since the list was read, an id that isn't
 * a contact in the scope fails with `UnknownContactError`. Those who were in
 * the group already stay in it.
 */
export const addContactsToGroupById = Effect.fn(
  "contact.addContactsToGroupById",
)(function* ({
  groupId,
  contactIds,
  ...member
}: ContactMember & { groupId: string; contactIds: string[] }) {
  const ids = [...new Set(contactIds)];
  yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      yield* requireContactGroup({ scope, groupId });
      const found = yield* txQuery((tx) =>
        tx.contact.count({
          where: { ...contactScopeWhere(scope), id: { in: ids } },
        }),
      );
      if (found < ids.length) {
        return yield* new UnknownContactError();
      }
      yield* joinContactGroup({ groupId, contactIds: ids });
    }),
  );
});

/** Takes one contact out of a group. They stay a contact. */
export const removeContactFromGroup = Effect.fn(
  "contact.removeContactFromGroup",
)(function* ({
  groupId,
  contactId,
  ...member
}: ContactMember & { groupId: string; contactId: string }) {
  yield* withContactScope(member, (scope) =>
    Effect.gen(function* () {
      yield* requireContactGroup({ scope, groupId });
      const { count } = yield* txQuery((tx) =>
        tx.contactGroupMember.deleteMany({
          where: { groupId, contactId, contact: contactScopeWhere(scope) },
        }),
      );
      if (count === 0) {
        return yield* new ContactNotInGroupError();
      }
    }),
  );
});

/** Takes whoever has an address out of a group. They stay a contact. */
export const removePersonFromContactGroup = Effect.fn(
  "contact.removePersonFromContactGroup",
)(function* ({
  groupId,
  email,
  ...member
}: ContactMember & { groupId: string; email: string }) {
  const { count } = yield* withContactScope(member, (scope) =>
    txQuery((tx) =>
      tx.contactGroupMember.deleteMany({
        where: {
          group: { id: groupId, ...contactScopeWhere(scope) },
          contact: { email, ...contactScopeWhere(scope) },
        },
      }),
    ),
  );
  return { count };
});
